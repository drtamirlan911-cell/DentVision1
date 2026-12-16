import { describe, expect, it } from 'vitest';
import { buildDentalLabOrderAcceptedEmail, buildDentalLabQuoteAccessEmail } from './dentalLabPublicEmails.js';

describe('public dental-lab transactional emails', () => {
  it('sends the one-time quote access credential only to the practice email', () => {
    const message = buildDentalLabQuoteAccessEmail({
      labName: '<Lab & Co>',
      practiceName: 'Smile <Practice>',
      inquiryId: 'inquiry-123',
      accessToken: 'secret-token-value',
    });

    expect(message.subject).toContain('DentVision');
    expect(message.html).toContain('&lt;Lab &amp; Co&gt;');
    expect(message.html).toContain('Smile &lt;Practice&gt;');
    expect(message.html).toContain('inquiry-123');
    expect(message.html).toContain('secret-token-value');
    expect(message.text).toContain('тот же номер телефона');
    expect(message.text).toContain('secret-token-value');
    expect(message.text).toContain('\n');
    expect(message.html).not.toContain('<Lab & Co>');
    expect(message.html).not.toContain('Smile <Practice>');
  });

  it('confirms accepted standalone orders without claiming payment has completed', () => {
    const message = buildDentalLabOrderAcceptedEmail({
      labName: 'Dental Lab',
      practiceName: 'Smile Practice',
      orderId: 'order-123',
      acceptedAmountMinor: '1250000',
      targetCompletionAt: '2027-01-20T00:00:00.000Z',
    });

    expect(message.subject).toContain('B2B-заказ');
    expect(message.html.replace(/\s/g, '')).toContain('12500,00');
    expect(message.text).toContain('order-123');
    expect(message.text).toContain('Оплата пока не проведена');
  });
});
