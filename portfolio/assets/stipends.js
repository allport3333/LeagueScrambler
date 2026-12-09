'use strict';

(function () {
  var windowSelect = document.getElementById('stipend-window');
  var thresholdSelect = document.getElementById('stipend-threshold');
  var reset = document.getElementById('stipend-reset');
  var records = [
    { id: 'T101', title: 'Inclusive learning', date: '2026-09-14', label: 'September 14, 2026', hours: 6 },
    { id: 'T102', title: 'Child safety', date: '2026-07-09', label: 'July 9, 2026', hours: 4 },
    { id: 'T102', title: 'Child safety', date: '2026-07-09', label: 'July 9, 2026', hours: 4 },
    { id: 'T103', title: 'Observation skills', date: '2026-04-20', label: 'April 20, 2026', hours: 3 },
    { id: 'T104', title: 'Family partnerships', date: '2026-11-10', label: 'November 10, 2026', hours: 5 },
    { id: 'T105', title: 'Professional ethics', date: '2026-12-08', label: 'December 8, 2026', hours: 2 }
  ];
  function render() {
    var twelveMonths = windowSelect.value === '12';
    var start = twelveMonths ? '2025-12-01' : '2026-06-01';
    var cutoff = '2026-12-01';
    var required = Number(thresholdSelect.value);
    var seen = new Set();
    var total = 0;
    var counted = 0;
    var body = document.getElementById('stipend-records');
    body.textContent = '';
    records.forEach(function (record) {
      var status = 'Counted';
      if (seen.has(record.id)) status = 'Duplicate record';
      else if (record.date < start) status = 'Before the window';
      else if (record.date > cutoff) status = 'After the cutoff';
      seen.add(record.id);
      var included = status === 'Counted';
      if (included) { total += record.hours; counted += 1; }
      var row = document.createElement('tr');
      var training = document.createElement('th');
      training.scope = 'row';
      training.textContent = record.title;
      var details = document.createElement('small');
      details.textContent = record.label + ' · ' + record.id;
      training.appendChild(details);
      var hours = document.createElement('td');
      hours.textContent = String(record.hours);
      var result = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = included ? 'record-counted' : 'record-excluded';
      badge.textContent = status;
      result.appendChild(badge);
      row.appendChild(training); row.appendChild(hours); row.appendChild(result); body.appendChild(row);
    });
    document.getElementById('stipend-window-label').textContent = 'Example window: ' + (twelveMonths ? 'December 1, 2025' : 'June 1, 2026') + ' through December 1, 2026';
    document.getElementById('stipend-hours').textContent = String(total);
    document.getElementById('stipend-count').textContent = counted + ' of ' + records.length + ' records count';
    var output = document.getElementById('stipend-result');
    output.className = total >= required ? 'notice notice-success' : 'notice';
    output.textContent = total >= required
      ? 'A total of ' + total + ' qualifying hours meets the ' + required + ' hour requirement in this example.'
      : 'A total of ' + total + ' qualifying hours is ' + (required - total) + ' hours short of the ' + required + ' hour requirement in this example.';
    reset.disabled = windowSelect.value === '6' && thresholdSelect.value === '12';
  }
  windowSelect.disabled = false;
  thresholdSelect.disabled = false;
  windowSelect.addEventListener('change', render);
  thresholdSelect.addEventListener('change', render);
  reset.addEventListener('click', function () { windowSelect.value = '6'; thresholdSelect.value = '12'; render(); });
  render();
}());
