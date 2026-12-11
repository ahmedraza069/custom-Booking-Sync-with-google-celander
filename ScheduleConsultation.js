import wixWindowFrontend from 'wix-window-frontend';
import wixData from 'wix-data';
import wixBookingsFrontend from 'wix-bookings-frontend';
import { getBookingServices, saveOrUpdateBookingRecord } from 'backend/inquiryHelper';

let bookingServices = [];
let servicesLoaded = false;
let isFallbackServices = false;
let slotLookupMap = {};
let lightboxContext = {};

$w.onReady(async function () {
    lightboxContext = wixWindowFrontend.lightbox.getContext() || {};
    console.log('Lightbox Context Received:', lightboxContext);

    // 1. Register onMessage first (before any await)
    $w('#html1').onMessage(async (event) => {
        const msg = event.data;
        if (!msg || !msg.type) return;

        if (msg.type === 'CLOSE_MODAL') {
            wixWindowFrontend.lightbox.close();
            return;
        }

        if (msg.type === 'IFRAME_READY') {
            if (servicesLoaded) {
                sendInitDataToIframe();
            }
            return;
        }

        if (msg.type === 'FETCH_SLOTS') {
            await fetchAndSendSlots(msg.serviceId, msg.year, msg.month);
            return;
        }

        if (msg.type === 'SUBMIT_BOOKING') {
            await processBooking(msg);
        }
    });

    try {
        bookingServices = await getBookingServices();
        console.log('Wix Bookings Services loaded (Backend):', bookingServices.length);

        if (!bookingServices || bookingServices.length === 0) {
            const frontRes = await wixData.query('Bookings/Services').find();
            bookingServices = frontRes.items || [];
            console.log('Wix Bookings Services loaded (Frontend):', bookingServices.length);
        }

        if (!bookingServices || bookingServices.length === 0) {
            console.warn('No services found in Wix Bookings! Loading fallback from Consultations CMS.');
            const cmsRes = await wixData.query('Consultations').ascending('order').find();
            bookingServices = (cmsRes.items || []).map((item) => ({
                _id: item.wixServiceId || item._id,
                serviceName: item.title
            }));
            isFallbackServices = true;
        }
    } catch (err) {
        console.error('Error loading services:', err);
    }

    servicesLoaded = true;

    sendInitDataToIframe();
});

// Date / ISO string / 'YYYY-MM-DD' -> 'YYYY-MM-DD' (timezone-er karone din jate na soray)
function toDateKey(value) {
    if (!value) return '';

    if (typeof value === 'string') {
        const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    }

    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';

    const isUtcMidnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
    const isLocalMidnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
    const useUtc = isUtcMidnight && !isLocalMidnight;

    const y = useUtc ? d.getUTCFullYear() : d.getFullYear();
    const mo = (useUtc ? d.getUTCMonth() : d.getMonth()) + 1;
    const day = useUtc ? d.getUTCDate() : d.getDate();
    return `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function sendInitDataToIframe() {
    const simplifiedServices = bookingServices.map((s) => ({
        id: s._id,
        name: s.serviceName || s.title || 'Unnamed Service'
    }));

    // Event date: page theke preselectedDate ashle seta, na hole inquiryData.eventDate theke
    const inquiry = lightboxContext.inquiryData || {};
    const preselectedDate = lightboxContext.preselectedDate || toDateKey(inquiry.eventDate);

    let preselectedServiceId = '';
    const target = (lightboxContext.consultationType || '').trim().toLowerCase();

    if (target) {
        const matched = simplifiedServices.find((s) => {
            const name = s.name.trim().toLowerCase();
            return name === target || name.includes(target) || target.includes(name);
        });
        if (matched) {
            preselectedServiceId = matched.id;
        }
    }

    console.log('Sending INIT_DATA:', {
        mode: lightboxContext.mode || 'new',
        servicesCount: simplifiedServices.length,
        preselectedServiceId,
        preselectedDate
    });

    $w('#html1').postMessage({
        type: 'INIT_DATA',
        mode: lightboxContext.mode || 'new',
        services: simplifiedServices,
        preselectedServiceId: preselectedServiceId,
        preselectedDate: preselectedDate, // 'YYYY-MM-DD' (form-er event date)
        prefill: {
            fullName: lightboxContext.fullName || '',
            email: lightboxContext.email || '',
            phone: lightboxContext.phone || ''
        }
    });
}

async function fetchAndSendSlots(serviceId, year, month) {
    slotLookupMap = {};

    if (isFallbackServices) {
        console.warn('Cannot fetch live slots because services are not set up in Wix Bookings yet.');
        $w('#html1').postMessage({ type: 'SLOTS_LOADED', slotsByDate: {} });
        return;
    }

    const now = new Date();
    const monthStart = new Date(year, month, 1, 0, 0, 0);
    const startDateTime = monthStart < now ? now : monthStart;
    const endDateTime = new Date(year, month + 1, 0, 23, 59, 59);

    try {
        const availability = await wixBookingsFrontend.getServiceAvailability(serviceId, {
            startDateTime: startDateTime,
            endDateTime: endDateTime
        });

        const slots = availability.slots || [];
        const slotsByDate = {};

        slots.forEach((slot) => {
            const start = new Date(slot.startDateTime);
            const dateKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
            const timeLabel = start.toLocaleTimeString('en-US', {
                hour: 'numeric',
                minute: '2-digit',
                hour12: true
            });
            const displayDateTime = start.toLocaleString('en-US', {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true
            });

            slotLookupMap[slot._id] = slot;

            if (!slotsByDate[dateKey]) {
                slotsByDate[dateKey] = [];
            }
            slotsByDate[dateKey].push({
                slotId: slot._id,
                timeLabel: timeLabel,
                displayDateTime: displayDateTime
            });
        });

        $w('#html1').postMessage({
            type: 'SLOTS_LOADED',
            slotsByDate: slotsByDate
        });
    } catch (err) {
        console.error('Error fetching availability:', err);
        $w('#html1').postMessage({
            type: 'SLOTS_LOADED',
            slotsByDate: {}
        });
    }
}

async function processBooking(msg) {
    try {
        const chosenSlot = slotLookupMap[msg.slotId];
        if (!chosenSlot) {
            throw new Error('Selected time slot is no longer available. Please choose another time.');
        }

        const serviceObj = bookingServices.find((s) => s._id === msg.serviceId);
        const formFields = buildBookingFormFields(serviceObj, msg.contact);

        const bookingResult = await wixBookingsFrontend.checkoutBooking({
            slot: chosenSlot,
            formFields: formFields
        });

        // Booking hoye gele (Wix Bookings -> Google Calendar sync auto), CMS-e ekta shompurno record save
        try {
            await saveOrUpdateBookingRecord({
                inquiryId: lightboxContext.inquiryId || '',
                inquiryData: lightboxContext.inquiryData || null,
                mode: lightboxContext.mode || 'new',
                fullName: msg.contact.fullName,
                email: msg.contact.email,
                phone: msg.contact.phone,
                consultationType: msg.serviceName,
                bookingDateTime: msg.displayDateTime,
                bookingId: bookingResult.bookingId || ''
            });
        } catch (saveErr) {
            // Booking already hoye geche, tai user ke error dekhai na (double booking thakate)
            console.error('Booking created but CMS save failed:', saveErr);
        }

        $w('#html1').postMessage({
            type: 'BOOKING_SUCCESS',
            serviceName: msg.serviceName,
            displayDateTime: msg.displayDateTime,
            email: msg.contact.email
        });
    } catch (err) {
        console.error('Booking failed:', err);
        $w('#html1').postMessage({
            type: 'BOOKING_ERROR',
            message: err.message || 'Unable to complete booking. Please try another time slot.'
        });
    }
}

function buildBookingFormFields(serviceObj, contact) {
    const fields = [];
    const serviceFields = (serviceObj && serviceObj.form && serviceObj.form.fields) || [];

    serviceFields.forEach((field) => {
        const label = (field.label || '').toLowerCase();
        const type = (field.type || '').toLowerCase();

        if (type === 'name' || label.includes('name')) {
            fields.push({ _id: field._id, value: contact.fullName });
        } else if (type === 'email' || label.includes('email')) {
            fields.push({ _id: field._id, value: contact.email });
        } else if (type === 'phone' || label.includes('phone')) {
            fields.push({ _id: field._id, value: contact.phone });
        }
    });

    return fields;
}