import wixData from 'wix-data';

const COLLECTION_ID = 'EventInquiries';
const OPTIONS = { suppressAuth: true };

export async function getBookingServices() {
    try {
        const res = await wixData.query('Bookings/Services').limit(50).find(OPTIONS);
        return res.items || [];
    } catch (err) {
        console.error('Error querying Bookings/Services:', err);
        return [];
    }
}

function clean(value) {
    return value === null || value === undefined ? '' : String(value).trim();
}

// 'YYYY-MM-DD' / ISO / Date -> Date (UTC midnight for plain dates)
function toDateOrNull(value) {
    if (!value) return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
}

/**
 * Booking shesh hole ekta shompurno record save kore.
 * - New client flow  : form-er shob data (inquiryData) + booking info ek record-e
 * - Existing client  : inquiryData nai, tai Existing Client record
 */
export async function saveOrUpdateBookingRecord(payload) {
    const inquiry = payload.inquiryData || null;

    const record = {
        fullName: clean(payload.fullName || (inquiry && inquiry.fullName)),
        email: clean(payload.email || (inquiry && inquiry.email)),
        phone: clean(payload.phone || (inquiry && inquiry.phone)),
        eventType: inquiry ? clean(inquiry.eventType) : 'Existing Client Session',
        otherEventType: inquiry ? clean(inquiry.otherEventType) : '',
        eventDate: inquiry ? toDateOrNull(inquiry.eventDate) : null,
        guestCount: inquiry ? Number(inquiry.guestCount) || 0 : 0,
        eventLocation: inquiry ? clean(inquiry.eventLocation) : '',
        estimatedBudget: inquiry ? clean(inquiry.estimatedBudget) : '',
        planningPackage: inquiry ? clean(inquiry.planningPackage) : '',
        eventDetails: inquiry
            ? clean(inquiry.eventDetails)
            : 'Booked directly via Existing Client Planning Meeting',
        consultationType:
            clean(payload.consultationType) ||
            clean(inquiry && inquiry.consultationType) ||
            'Existing Client Planning Meeting',
        bookingDateTime: clean(payload.bookingDateTime),
        bookingId: clean(payload.bookingId),
        clientType: inquiry ? 'New Client' : 'Existing Client',
        status: 'Booked'
    };

    // Purono flow-er jonno: inquiryId thakle sheta update kore
    if (payload.inquiryId) {
        const existing = await wixData.get(COLLECTION_ID, payload.inquiryId, OPTIONS);
        if (existing) {
            return await wixData.update(COLLECTION_ID, { ...existing, ...record }, OPTIONS);
        }
    }

    return await wixData.insert(COLLECTION_ID, record, OPTIONS);
}
