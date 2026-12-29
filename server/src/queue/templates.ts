import { formatCurrency, formatUtcTimeRange } from '../../../shared/time.js';

export interface RenderedEmail {
  subject: string;
  bodyText: string;
  bodyHtml: string;
}

export function renderBookingEmail(
  template: string,
  context: {
    userName: string;
    resourceName: string;
    resourceLocation: string;
    title: string;
    startTime: string;
    endTime: string;
    priceCents?: number;
    refundCents?: number;
    penaltyCents?: number;
    tier?: string;
    reason?: string;
  },
): RenderedEmail {
  const dateLabel = context.startTime.slice(0, 10);
  const timeRange = formatUtcTimeRange(context.startTime, context.endTime);

  const wrap = (heading: string, lines: string[], badgeColor = '#0f766e') => ({
    bodyText: `${heading}\n\n${lines.join('\n')}\n\n— SlotGuard Scheduler`,
    bodyHtml: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;border:1px solid #e2e8f0;border-radius:12px;padding:24px;color:#0f172a">
        <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badgeColor};color:#fff;font-size:12px;font-weight:600">${heading}</div>
        <h2 style="margin:14px 0 8px;font-size:18px">${context.title}</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:14px">${context.resourceName} · ${context.resourceLocation}</p>
        <p style="margin:0 0 12px;font-size:14px"><strong>${dateLabel}</strong> · ${timeRange}</p>
        ${lines.map((l) => `<p style="margin:6px 0;font-size:14px;color:#334155">${l}</p>`).join('')}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0"/>
        <p style="margin:0;font-size:12px;color:#94a3b8">SlotGuard Conflict-Aware Scheduler</p>
      </div>
    `.trim(),
  });

  switch (template) {
    case 'booking.confirmation': {
      const lines = [
        `Hi ${context.userName}, your slot is locked in atomically with zero conflicts.`,
        `Total price: ${formatCurrency(context.priceCents ?? 0)}.`,
      ];
      return {
        subject: `Booking Confirmed · ${context.resourceName} (${dateLabel})`,
        ...wrap('Confirmed', lines, '#0f766e'),
      };
    }
    case 'booking.reminder_24h': {
      const lines = [
        `Hi ${context.userName}, friendly reminder that your reservation is coming up in 24 hours.`,
        `Need to change plans? Reschedule or cancel early to avoid late fees.`,
      ];
      return {
        subject: `Reminder (24h) · ${context.resourceName} tomorrow`,
        ...wrap('24h Reminder', lines, '#2563eb'),
      };
    }
    case 'booking.reminder_1h': {
      const lines = [
        `Hi ${context.userName}, your slot starts in 1 hour at ${context.resourceLocation}.`,
        `Please arrive 5 minutes early for check-in.`,
      ];
      return {
        subject: `Starting Soon (1h) · ${context.resourceName}`,
        ...wrap('Starts in 1h', lines, '#d97706'),
      };
    }
    case 'booking.cancelled': {
      const lines = [
        `Hi ${context.userName}, your reservation has been cancelled (${context.tier ?? 'standard'}).`,
        `Refund: ${formatCurrency(context.refundCents ?? 0)} · Penalty: ${formatCurrency(context.penaltyCents ?? 0)}.`,
        context.reason ? `Reason: ${context.reason}` : '',
      ].filter(Boolean);
      return {
        subject: `Booking Cancelled · ${context.resourceName} (${dateLabel})`,
        ...wrap('Cancelled', lines, '#dc2626'),
      };
    }
    case 'booking.rescheduled': {
      const lines = [
        `Hi ${context.userName}, your booking has been moved atomically to ${dateLabel} (${timeRange}).`,
        `Previous reminders were cancelled and refreshed for the new slot.`,
      ];
      return {
        subject: `Booking Rescheduled · ${context.resourceName}`,
        ...wrap('Rescheduled', lines, '#7c3aed'),
      };
    }
    case 'waitlist.notified': {
      const lines = [
        `Good news ${context.userName}! A previously booked slot just opened up.`,
        `Open SlotGuard now to claim ${dateLabel} (${timeRange}) before someone else grabs it.`,
      ];
      return {
        subject: `Slot Available · ${context.resourceName} (${dateLabel})`,
        ...wrap('Waitlist Alert', lines, '#059669'),
      };
    }
    default: {
      return {
        subject: `SlotGuard Update · ${context.resourceName}`,
        ...wrap('Notification', [`Update for ${context.userName}: ${context.title}`]),
      };
    }
  }
}
