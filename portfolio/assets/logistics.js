(function () {
  'use strict';

  var settings = document.getElementById('logistics-page-settings');
  if (!settings) return;

  var order = ['dispatch', 'equipment', 'documents', 'help'];
  var pages = {
    dispatch: { title: 'Dispatch overview', detail: 'Sample route 104 · Cedar depot to Lakeview depot', enabled: true },
    equipment: { title: 'Equipment check', detail: 'Sample vehicle 27 · Review the prepared equipment checklist', enabled: true },
    documents: { title: 'Document checklist', detail: 'Two sample documents · Review the prepared checklist', enabled: true },
    help: { title: 'Help and contacts', detail: 'Sample support guide · Prepared contact categories', enabled: false }
  };
  var preview = document.getElementById('logistics-preview');
  var status = document.getElementById('logistics-status');
  var reset = document.getElementById('reset-logistics');
  var rows = {};

  order.forEach(function (id) {
    rows[id] = settings.querySelector('[data-page="' + id + '"]');
    var input = rows[id].querySelector('input');
    if (input) input.disabled = false;
  });

  function render(message) {
    var visible = order.filter(function (id) { return pages[id].enabled; });
    var focused = document.activeElement;

    order.forEach(function (id, index) {
      var row = rows[id];
      settings.appendChild(row);
      row.querySelector('.logistics-order').textContent = String(index + 1);
      if (id !== 'dispatch') {
        var input = row.querySelector('input');
        input.checked = pages[id].enabled;
        row.querySelector('[data-direction="up"]').disabled = index === 1;
        row.querySelector('[data-direction="down"]').disabled = index === order.length - 1;
      }
    });

    preview.replaceChildren();
    visible.forEach(function (id, index) {
      var item = document.createElement('li');
      var number = document.createElement('span');
      var copy = document.createElement('div');
      var title = document.createElement('strong');
      var description = document.createElement('p');
      number.className = 'logistics-preview-number';
      number.textContent = String(index + 1);
      title.textContent = pages[id].title;
      description.textContent = pages[id].detail;
      copy.append(title, description);
      item.append(number, copy);
      preview.appendChild(item);
    });

    document.getElementById('logistics-page-count').textContent = visible.length + (visible.length === 1 ? ' page' : ' pages');
    status.textContent = (message ? message + ' ' : '') + visible.length + (visible.length === 1 ? ' sample page is visible.' : ' sample pages are visible.') + ' Dispatch overview remains first.';
    reset.disabled = false;
    if (focused && focused !== document.body && !focused.disabled) focused.focus();
  }

  settings.addEventListener('change', function (event) {
    if (event.target.tagName !== 'INPUT') return;
    var row = event.target.closest('[data-page]');
    var id = row.getAttribute('data-page');
    if (id === 'dispatch' || !pages[id]) return;
    pages[id].enabled = event.target.checked;
    render(pages[id].title + (pages[id].enabled ? ' is shown.' : ' is hidden.'));
  });

  settings.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-direction]');
    if (!button || button.disabled) return;
    var id = button.closest('[data-page]').getAttribute('data-page');
    var index = order.indexOf(id);
    var target = index + (button.getAttribute('data-direction') === 'up' ? -1 : 1);
    if (index < 1 || target < 1 || target >= order.length) return;
    order.splice(index, 1);
    order.splice(target, 0, id);
    render(pages[id].title + ' moved ' + button.getAttribute('data-direction') + '.');
    if (button.disabled) rows[id].querySelector('input').focus();
  });

  reset.addEventListener('click', function () {
    order = ['dispatch', 'equipment', 'documents', 'help'];
    pages.equipment.enabled = true;
    pages.documents.enabled = true;
    pages.help.enabled = false;
    render('Default configuration restored.');
  });

  render('');
}());
