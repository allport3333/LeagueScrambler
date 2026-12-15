'use strict';

(function () {
  const stages = [
    ['Writing', 'Writing', 'Two writers start from the same code',
      'One writer fixes a date filter. Another restores keyboard focus when a dialog closes. They work on separate branches, even though both edit the same file.',
      'Both writers started.', 'Check both changes'],
    ['Needs correction', 'Approved', 'Review finds a missing case',
      'The date filter passes its tests, but the reviewer asks what happens if both dates are the same. The keyboard fix passes its own review and can proceed.',
      'The reviewer requested a test for a single day.', 'Integrate the keyboard fix'],
    ['Correcting', 'Integrated', 'One change can finish while the other waits',
      'The keyboard fix is now on the development branch. The first writer adds a test for a single day and corrects how the filter handles the end of the day.',
      'The keyboard fix reached the development branch.', 'Combine and test'],
    ['In review', 'Integrated', 'The reviewer checks the combined version',
      'The development branch changed while the writer was working. A fresh review checks that the filter includes the full day and the keyboard fix still works.',
      'The combined version passed both regression tests.', 'Show the review decision'],
    ['Integrated', 'Integrated', 'Both fixes are in development',
      'The reviewer approved the combined changes. The history keeps the original finding and the checks that resolved it. A production release is a separate decision.',
      'The date filter fix passed review and joined the keyboard fix.', 'Replay example']
  ];
  const byId = id => document.getElementById(id);
  let step = 0;
  function render() {
    const [filter, focus, title, detail, , action] = stages[step];
    byId('filter-state').textContent = filter;
    byId('focus-state').textContent = focus;
    byId('stage-index').textContent = 'Step ' + (step + 1) + ' of ' + stages.length;
    byId('stage-title').textContent = title;
    byId('stage-change').textContent = detail;
    byId('advance').textContent = action;
    byId('rewind').disabled = step === 0;
    byId('stage-log').replaceChildren(...stages.slice(0, step + 1).map(entry => {
      const item = document.createElement('li');
      item.textContent = entry[4];
      return item;
    }));
  }
  byId('advance').disabled = false;
  byId('advance').addEventListener('click', function () {
    step = (step + 1) % stages.length;
    render();
  });
  byId('rewind').addEventListener('click', function () {
    if (step === 1) byId('advance').focus();
    step = Math.max(0, step - 1);
    render();
  });
  render();
}());
