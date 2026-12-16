function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);
}

function formatTenge(amountMinor: bigint | string | number): string {
  const amount = Number(amountMinor) / 100;
  return Number.isFinite(amount)
    ? amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₸'
    : '—';
}

export function buildDentalLabQuoteAccessEmail(input: {
  labName: string;
  practiceName: string;
  inquiryId: string;
  accessToken: string;
}) {
  const labName = escapeHtml(input.labName);
  const practiceName = escapeHtml(input.practiceName);
  const inquiryId = escapeHtml(input.inquiryId);
  const accessToken = escapeHtml(input.accessToken);
  const subject = 'Доступ к вашему запросу в DentVision';
  const text = [
    'Здравствуйте!',
    '',
    `Практика: ${input.practiceName}`,
    `Лаборатория: ${input.labName}`,
    `Номер запроса: ${input.inquiryId}`,
    `Секретный ключ: ${input.accessToken}`,
    '',
    'Сохраните номер и ключ. На странице «Зуботехнические лаборатории» DentVision откройте раздел «Мои запросы и сметы».',
    'Для проверки статуса используйте тот же номер телефона, который указали при отправке запроса, а также номер запроса и секретный ключ.',
    'Не пересылайте ключ посторонним: он даёт доступ к коммерческому предложению и принятию сметы.',
  ].join('\\n');
  const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:28px 22px;color:#18202A">
  <h1 style="font-size:20px;margin:0 0 16px">Запрос зарегистрирован</h1>
  <p style="font-size:14px;line-height:1.6">Здравствуйте, ${practiceName}!</p>
  <p style="font-size:14px;line-height:1.6">Ваш запрос в лабораторию <strong>${labName}</strong> создан. Сохраните данные доступа ниже.</p>
  <div style="border:1px solid #D9DEE6;border-radius:10px;padding:16px;margin:18px 0">
    <p style="margin:0 0 6px;color:#647084;font-size:12px">Номер запроса</p>
    <p style="margin:0 0 14px;font-family:monospace;font-size:14px;word-break:break-all">${inquiryId}</p>
    <p style="margin:0 0 6px;color:#647084;font-size:12px">Секретный ключ доступа</p>
    <p style="margin:0;font-family:monospace;font-size:13px;word-break:break-all">${accessToken}</p>
  </div>
  <p style="font-size:13px;line-height:1.6">Откройте страницу «Зуботехнические лаборатории» DentVision и раздел «Мои запросы и сметы». Введите номер запроса, тот же телефон, который указали в форме, и секретный ключ.</p>
  <p style="font-size:12px;line-height:1.6;color:#687386">Не пересылайте ключ посторонним. Он даёт доступ к вашему коммерческому предложению и возможности принять смету.</p>
</div>`.trim();
  return { subject, html, text };
}

export function buildDentalLabOrderAcceptedEmail(input: {
  labName: string;
  practiceName: string;
  orderId: string;
  acceptedAmountMinor: bigint | string | number;
  targetCompletionAt: Date | string | null;
}) {
  const labName = escapeHtml(input.labName);
  const practiceName = escapeHtml(input.practiceName);
  const orderId = escapeHtml(input.orderId);
  const amount = formatTenge(input.acceptedAmountMinor);
  const target = input.targetCompletionAt
    ? new Date(input.targetCompletionAt).toLocaleDateString('ru-RU')
    : 'уточняется с лабораторией';
  const subject = 'Смета принята — B2B-заказ оформлен в DentVision';
  const text = [
    'Здравствуйте!',
    '',
    `Практика: ${input.practiceName}`,
    `Лаборатория: ${input.labName}`,
    `Номер заказа: ${input.orderId}`,
    `Согласованная сумма: ${amount}`,
    `Плановый срок: ${target}`,
    '',
    'Заказ передан в производственную очередь лаборатории. Оплата пока не проведена; согласуйте способ оплаты и передачу материалов напрямую с лабораторией.',
  ].join('\\n');
  const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:28px 22px;color:#18202A">
  <h1 style="font-size:20px;margin:0 0 16px">Заказ оформлен</h1>
  <p style="font-size:14px;line-height:1.6">Здравствуйте, ${practiceName}!</p>
  <p style="font-size:14px;line-height:1.6">Вы приняли смету лаборатории <strong>${labName}</strong>. Создан самостоятельный B2B-заказ.</p>
  <div style="border:1px solid #D9DEE6;border-radius:10px;padding:16px;margin:18px 0">
    <p style="margin:0 0 6px;color:#647084;font-size:12px">Номер заказа</p>
    <p style="margin:0 0 14px;font-family:monospace;font-size:14px;word-break:break-all">${orderId}</p>
    <p style="margin:0 0 6px;color:#647084;font-size:12px">Согласованная сумма</p>
    <p style="margin:0 0 14px;font-size:18px;font-weight:700">${amount}</p>
    <p style="margin:0 0 6px;color:#647084;font-size:12px">Плановый срок</p>
    <p style="margin:0;font-size:14px">${escapeHtml(target)}</p>
  </div>
  <p style="font-size:13px;line-height:1.6">Заказ передан в производственную очередь. Оплата пока не проведена: согласуйте способ оплаты и передачу материалов напрямую с лабораторией.</p>
</div>`.trim();
  return { subject, html, text };
}
