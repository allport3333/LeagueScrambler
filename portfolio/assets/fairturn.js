'use strict';

(function () {
  const byId = id => document.getElementById(id);
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const usd = cents => money.format(cents / 100);
  const form = byId('split-form');
  const amount = byId('total');
  function calculate() {
    const input = amount.value.trim();
    const parts = /^([0-9]{1,4})(?:\.([0-9]{1,2}))?$/.exec(input);
    const cents = parts ? Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0')) : 0;
    if (cents < 1) {
      amount.setAttribute('aria-invalid', 'true');
      byId('amount-error').hidden = false;
      byId('split-result').hidden = true;
      amount.focus();
      return;
    }
    byId('amount-error').hidden = true;
    amount.removeAttribute('aria-invalid');
    const jordanPaid = byId('payer').value === 'Jordan';
    const percentage = Number(byId('split').value);
    // Round a half cent toward Jordan, and give Sam the exact remainder.
    const jordan = Math.floor((cents * percentage + 50) / 100);
    const sam = cents - jordan;
    const owed = jordanPaid ? sam : jordan;
    byId('jordan-paid').textContent = usd(jordanPaid ? cents : 0);
    byId('sam-paid').textContent = usd(jordanPaid ? 0 : cents);
    byId('jordan-share').textContent = usd(jordan);
    byId('sam-share').textContent = usd(sam);
    byId('balance').textContent = owed ? (jordanPaid ? 'Sam owes Jordan ' : 'Jordan owes Sam ') + usd(owed) : 'Neither person owes anything.';
    byId('explain').textContent = 'The shares add up to ' + usd(cents) + '. ' +
      ((cents * percentage) % 100 === 50 ? 'On a half cent tie, this example assigns the extra cent to Jordan.' :
        'Jordan covers ' + percentage + '% and Sam covers ' + (100 - percentage) + '%, rounded to cents.');
    byId('split-result').hidden = false;
  }
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    calculate();
  });
  form.addEventListener('input', function () {
    byId('split-result').hidden = true;
    byId('amount-error').hidden = true;
    amount.removeAttribute('aria-invalid');
  });
  form.addEventListener('reset', function () { window.setTimeout(calculate, 0); });
  form.querySelector('fieldset').disabled = false;
  calculate();
}());
