const fetch = global.fetch || require('node-fetch');
(async () => {
  const payload = {
    guestSessionId: 'guest-test-' + Date.now(),
    customer: { name: 'Test User', email: 'test@example.com', phone: '0812345678' },
    shippingAddress: {
      recipientName: 'Test User',
      phone: '0812345678',
      addressLine: 'Jl Test 123',
      city: 'Jakarta',
      province: 'DKI Jakarta',
      postalCode: '12345',
      country: 'Indonesia'
    },
    items: [{ productCode: 'classic-black-glasses', variantId: null, quantity: 1 }],
    paymentMethod: 'TRANSFER'
  };
  try {
    const res = await fetch('http://localhost:3001/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    console.log('Status:', res.status);
    console.log('Response:', JSON.stringify(data));
  } catch (e) {
    console.error('Error:', e);
  }
})();

