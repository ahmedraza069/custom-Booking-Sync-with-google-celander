import wixLocationFrontend from 'wix-location-frontend';
import wixWindowFrontend from 'wix-window-frontend';

const FORM_ID = '#form1'; // form-er ID panel-e ei nam-i thakte hobe: form1

// ---------- Helpers ----------

function toText(value) {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.map(toText).filter(Boolean).join(', ');
    if (typeof value === 'object') return String(value.label || value.value || '');
    return String(value).trim();
}

function toAddress(value) {
    if (!value) return '';
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) return toAddress(value[0]);

    const addr = value.address || value;
    if (addr.formatted) return String(addr.formatted);

    const parts = [
        addr.streetAddress && (addr.streetAddress.formatted ||
            [addr.streetAddress.number, addr.streetAddress.name].filter(Boolean).join(' ')),
        addr.city,
        addr.subdivision,
        addr.country
    ].filter(Boolean);

    return parts.join(', ');
}

// Form-er date field -> 'YYYY-MM-DD' (timezone-er karone din jate ek din age-pichhe na hoy)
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
    const m = (useUtc ? d.getUTCMonth() : d.getMonth()) + 1;
    const day = useUtc ? d.getUTCDate() : d.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ?service=... from URL (already decoded by Wix)
function getPreselectedService() {
    const q = wixLocationFrontend.query || {};
    const raw = q.service ? String(q.service) : '';
    try {
        return decodeURIComponent(raw.replace(/\+/g, ' ')).trim();
    } catch (e) {
        return raw.replace(/\+/g, ' ').trim();
    }
}

// ---------- Page ----------

$w.onReady(function () {
    const preselectedService = getPreselectedService();
    const form = $w(FORM_ID);

    let lastValues = null; // onSubmit-e dhora form value
    let isOpening = false;

    // 1) Submit click-e value gulo shudhu dhore rakhi (ekhane popup khuli na,
    //    karon validation fail holeo onSubmit fire hoy)
    form.onSubmit((event) => {
        console.log('Full event object: ', event);
        lastValues = event || {};
    });

    // 2) Shudhu form shokol (valid) vabe submit hole popup khulbe
    form.onSubmitSuccess(() => {
        if (isOpening || !lastValues) return;
        isOpening = true;

        const v = lastValues;
        const eventDateKey = toDateKey(v.event_date);

        const inquiryData = {
            fullName: [toText(v.first_name), toText(v.last_name)].filter(Boolean).join(' '),
            email: toText(v.email),
            phone: toText(v.phone_number),
            eventType: toText(v.event_type),
            otherEventType: toText(v.event_type_other),
            eventDate: eventDateKey, // 'YYYY-MM-DD'
            guestCount: Number(v.guest_count_estimated) || 0,
            eventLocation: toAddress(v.event_location_city_1),
            estimatedBudget: toText(v.estimated_overall_event_budget),
            planningPackage: toText(v.planning_package_interested_in),
            eventDetails: toText(v.long_answer),
            consultationType: preselectedService
        };

        console.log('Inquiry data (CMS-e ekhon save hocche na, booking-er pore hobe): ', inquiryData);
        lastValues = null;

        wixWindowFrontend
            .openLightbox('ScheduleConsultation', {
                mode: 'new',
                fullName: inquiryData.fullName,
                email: inquiryData.email,
                phone: inquiryData.phone,
                consultationType: preselectedService,
                preselectedDate: eventDateKey,
                inquiryData: inquiryData
            })
            .catch((err) => console.error('Lightbox open failed:', err))
            .finally(() => {
                isOpening = false;
            });
    });

    form.onSubmitFailure((err) => {
        console.error('Form submit failed:', err);
    });
});