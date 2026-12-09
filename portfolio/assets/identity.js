(function () {
  'use strict';

  var steps = document.getElementById('identity-steps');
  var result = document.getElementById('identity-result');
  if (!steps || !result) return;

  var defaults = [
    ['Validate the identity response', 'Begin a simulation to see the assumed validation result.', ''],
    ['Resolve the application profile', 'Use an established provider and subject association.', ''],
    ['Determine the next step', 'Continue to the existing profile or a controlled linking flow.', '']
  ];
  var validated = ['Identity response accepted', 'This example assumes the provider response passed issuer, signature, audience, and expiry checks.', 'is-complete'];
  var scenarios = {
    existing: {
      steps: [validated,
        ['Established link found', 'The sample provider and subject association resolves to Alex\'s existing application profile.', 'is-complete'],
        ['Application access evaluated', 'The application uses its own permissions for the existing profile. Its saved history stays associated with that profile.', 'is-complete']],
      title: 'Existing profile reached.',
      description: 'The simulated identity resolves through an established link. No duplicate profile is created.',
      state: 'notice-success'
    },
    new: {
      steps: [validated,
        ['No established link found', 'This provider and subject combination has no saved profile association in the example.', 'is-complete'],
        ['Controlled linking required', 'Offer verified access to an existing account or permitted onboarding. A matching email alone does not authorize a link.', 'is-blocked']],
      title: 'Continue through an account linking flow.',
      description: 'The simulation stops before linking or creating a profile. The identity has been accepted, but its application association is still unresolved.',
      state: 'notice-warning'
    },
    invalid: {
      steps: [
        ['Identity response rejected', 'The prepared response fails the example\'s validation requirement.', 'is-blocked'],
        ['Profile lookup skipped', 'An untrusted identity is not used to resolve an application profile.', ''],
        ['Application access withheld', 'The attempt ends with a retry path. Existing profiles and links are unchanged.', '']],
      title: 'The simulated attempt is blocked.',
      description: 'No profile lookup or account linking takes place. Choose another scenario to explore an accepted identity response.',
      state: 'notice-warning'
    }
  };

  function renderSteps(items) {
    steps.replaceChildren();
    items.forEach(function (item, index) {
      var row = document.createElement('li');
      row.className = 'flow-step' + (item[2] ? ' ' + item[2] : '');
      var number = document.createElement('span');
      number.className = 'step-number';
      number.setAttribute('aria-hidden', 'true');
      number.textContent = String(index + 1);
      var copy = document.createElement('div');
      copy.className = 'flow-step-copy';
      var title = document.createElement('strong');
      title.textContent = item[0];
      var description = document.createElement('p');
      description.textContent = item[1];
      copy.append(title, description);
      row.append(number, copy);
      steps.append(row);
    });
  }

  function renderResult(title, description, state) {
    result.className = 'notice' + (state ? ' ' + state : '');
    var heading = document.createElement('strong');
    heading.textContent = title;
    var detail = document.createElement('p');
    detail.textContent = description;
    result.replaceChildren(heading, detail);
  }

  function clearSimulation() {
    renderSteps(defaults);
    renderResult('Ready to explore.', 'Select a scenario and run the simulation.', '');
  }

  document.getElementById('run-identity').addEventListener('click', function () {
    var selected = document.querySelector('input[name="identity-scenario"]:checked');
    var scenario = scenarios[selected.value];
    renderSteps(scenario.steps);
    renderResult(scenario.title, scenario.description, scenario.state);
  });

  document.querySelectorAll('input[name="identity-scenario"]').forEach(function (radio) {
    radio.addEventListener('change', clearSimulation);
  });
  document.getElementById('reset-identity').addEventListener('click', function () {
    document.querySelector('input[name="identity-scenario"][value="existing"]').checked = true;
    clearSimulation();
  });
}());
