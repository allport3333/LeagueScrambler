(function () {
  'use strict';

  // Fixed fictional examples for the portfolio. This does not generate assignments.
  var players = [
    { name: 'Alex Mercer', firstName: 'Alex' },
    { name: 'Blair Rowan', firstName: 'Blair' },
    { name: 'Casey Vale', firstName: 'Casey' },
    { name: 'Drew Linden', firstName: 'Drew' },
    { name: 'Eden Fox', firstName: 'Eden' },
    { name: 'Finley Stone', firstName: 'Finley' },
    { name: 'Morgan Reed', firstName: 'Morgan' },
    { name: 'Taylor Brooks', firstName: 'Taylor' }
  ];
  var sampleRounds = [
    [[0, 1], [2, 3], [4, 5], [6, 7]],
    [[0, 2], [1, 4], [3, 6], [5, 7]],
    [[0, 3], [1, 5], [2, 7], [4, 6]]
  ];
  var currentRound = 0;
  var courts = document.getElementById('sample-courts');
  var roundHeading = document.getElementById('sample-round-heading');
  var roundStatus = document.getElementById('sample-round-status');
  var nextButton = document.getElementById('next-sample-round');
  var resetButton = document.getElementById('reset-sample-rounds');

  if (!courts || !roundHeading || !roundStatus || !nextButton || !resetButton) {
    return;
  }

  function earlierTeammates(playerIndex) {
    var names = [];
    sampleRounds.slice(0, currentRound).forEach(function (round) {
      round.forEach(function (team) {
        if (team[0] === playerIndex) {
          names.push(players[team[1]].firstName);
        } else if (team[1] === playerIndex) {
          names.push(players[team[0]].firstName);
        }
      });
    });
    return names.length ? names.join(', ') : 'None yet';
  }

  function createTeam(team, teamNumber) {
    var section = document.createElement('section');
    var heading = document.createElement('h4');
    heading.id = 'sample-team-' + teamNumber;
    heading.textContent = 'Team ' + teamNumber;
    section.setAttribute('aria-labelledby', heading.id);
    section.appendChild(heading);

    var list = document.createElement('ul');
    list.className = 'team-list';
    team.forEach(function (playerIndex) {
      var row = document.createElement('li');
      row.className = 'player-row';
      var details = document.createElement('span');
      details.className = 'player-details';
      var name = document.createElement('strong');
      name.textContent = players[playerIndex].name;
      var previous = document.createElement('small');
      previous.className = 'helper';
      previous.textContent = 'Earlier teammates: ' + earlierTeammates(playerIndex);
      details.appendChild(name);
      details.appendChild(previous);
      row.appendChild(details);
      list.appendChild(row);
    });
    section.appendChild(list);
    return section;
  }

  function renderRound() {
    var round = sampleRounds[currentRound];
    var fragment = document.createDocumentFragment();

    for (var courtIndex = 0; courtIndex < 2; courtIndex += 1) {
      var court = document.createElement('section');
      court.className = 'court-card';
      var courtHeading = document.createElement('h3');
      courtHeading.id = 'sample-court-' + (courtIndex + 1);
      courtHeading.textContent = 'Court ' + (courtIndex + 1);
      court.setAttribute('aria-labelledby', courtHeading.id);
      court.appendChild(courtHeading);

      var teams = document.createElement('div');
      teams.className = 'teams-grid';
      var firstTeamIndex = courtIndex * 2;
      teams.appendChild(createTeam(round[firstTeamIndex], firstTeamIndex + 1));
      teams.appendChild(createTeam(round[firstTeamIndex + 1], firstTeamIndex + 2));
      court.appendChild(teams);
      fragment.appendChild(court);
    }

    courts.replaceChildren(fragment);
    roundHeading.textContent = 'Sample round ' + (currentRound + 1) + ' of ' + sampleRounds.length;
    nextButton.disabled = currentRound === sampleRounds.length - 1;
    resetButton.disabled = currentRound === 0;

    var message = currentRound === 0
      ? 'All eight fictional players are paired across two courts.'
      : 'Every player has a different teammate from the earlier sample rounds.';
    if (currentRound === sampleRounds.length - 1) {
      message += ' This is the final prepared round. Reset the example to start again.';
    }
    roundStatus.textContent = roundHeading.textContent + '. ' + message;
  }

  nextButton.addEventListener('click', function () {
    if (currentRound < sampleRounds.length - 1) {
      currentRound += 1;
      renderRound();
    }
  });

  resetButton.addEventListener('click', function () {
    currentRound = 0;
    renderRound();
  });

  renderRound();
}());
