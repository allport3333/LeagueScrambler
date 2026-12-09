(function () {
  'use strict';

  var form = document.getElementById('workshop-form');
  if (!form) return;

  var title = document.getElementById('workshop-title');
  var start = document.getElementById('start-date');
  var end = document.getElementById('end-date');
  var hours = document.getElementById('learning-hours');
  var format = document.getElementById('workshop-format');
  var minimum = document.getElementById('minimum-hours');
  var compare = document.getElementById('compare-dates');
  var result = document.getElementById('questionnaire-result');
  var fields = [title, start, end, hours, format];

  function setError(field, message) {
    document.getElementById(field.id + '-error').textContent = message;
    field.setAttribute('aria-invalid', message ? 'true' : 'false');
    field.setCustomValidity(message);
  }

  function validate(focusError) {
    var errors = [];
    fields.forEach(function (field) { setError(field, ''); });

    function reject(field, message) {
      setError(field, message);
      errors.push({ field: field, message: message });
    }

    if (!title.value.trim()) reject(title, 'Enter a workshop title.');
    if (!start.value) reject(start, 'Choose a start date.');
    if (!end.value) reject(end, 'Choose an end date.');
    else if (compare.checked && start.value && end.value <= start.value) {
      reject(end, 'The end date must follow the start date.');
    }

    var count = hours.valueAsNumber;
    var required = Number(minimum.value);
    if (hours.value === '' || !Number.isFinite(count)) {
      reject(hours, 'Enter the number of learning hours.');
    } else if (count < required) {
      reject(hours, 'Enter at least ' + required + (required === 1 ? ' learning hour.' : ' learning hours.'));
    } else if (count > 200) {
      reject(hours, 'Use 200 learning hours or fewer for this example.');
    } else if (hours.validity.stepMismatch) {
      reject(hours, 'Enter learning hours in increments of half an hour.');
    }
    if (!format.value) reject(format, 'Choose a workshop format.');

    result.replaceChildren();
    var heading = document.createElement('strong');
    var explanation = document.createElement('p');
    result.className = 'notice ' + (errors.length ? 'notice-warning' : 'notice-success');
    if (errors.length) {
      heading.textContent = errors.length === 1 ? 'One answer needs attention.' : errors.length + ' answers need attention.';
      explanation.textContent = errors.map(function (error) { return error.message; }).join(' ');
      if (focusError) errors[0].field.focus();
    } else {
      heading.textContent = 'This example passes the selected rules.';
      explanation.textContent = 'The answers meet the current requirements. Nothing has been submitted or saved.';
    }
    result.append(heading, explanation);
    return errors.length === 0;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    validate(true);
  });
  document.getElementById('validate-questionnaire').disabled = false;
  form.addEventListener('input', function () { validate(false); });
  form.addEventListener('change', function () { validate(false); });
  minimum.addEventListener('change', function () { validate(false); });
  compare.addEventListener('change', function () { validate(false); });

  document.getElementById('valid-sample').addEventListener('click', function () {
    title.value = 'Supporting learning through play';
    start.value = '2026-05-14';
    end.value = '2026-05-15';
    hours.value = String(Math.max(3, Number(minimum.value)));
    format.value = 'inperson';
    validate(false);
  });

  document.getElementById('reset-questionnaire').addEventListener('click', function () {
    form.reset();
    minimum.value = '2';
    compare.checked = true;
    validate(false);
  });

  validate(false);
}());
