(function () {
  'use strict';

  // This portfolio demonstration is deliberately deterministic and browser only.
  // Its original sample documents and prepared results contain no company data.
  const samples = {
    complete: {
      name: 'Jordan Reed',
      intro: 'This sample certifies that',
      course: 'completed Foundations of Playful Learning',
      hours: '4 hours',
      date: 'October 12, 2026',
      quality: 'Sample text is readable.',
      status: 'success',
      heading: 'Required sample fields found',
      description: 'The prepared result includes a participant name, course title, learning hours, and completion date. This sample check does not establish authenticity or licensing eligibility.',
      next: 'Continue through the application workflow. A specialist can still verify the document and its relevance to the application.'
    },
    missing: {
      name: 'Jordan Reed',
      intro: 'This sample certifies that',
      course: 'completed Foundations of Playful Learning',
      hours: '4 hours',
      date: 'Not provided',
      quality: 'The sample has no completion date.',
      status: 'warning',
      heading: 'A completion date is missing',
      description: 'The prepared result identifies the participant, course, and learning hours. It cannot locate a completion date in this fictional certificate.',
      next: 'Ask the applicant to provide a certificate that includes its completion date, or send the document to a specialist for review.'
    },
    unreadable: {
      name: 'Text unavailable',
      intro: 'Sample scan quality is insufficient',
      course: 'Course title cannot be read',
      hours: 'Cannot be read',
      date: 'Cannot be read',
      quality: 'Unreadable sample represented with text for accessibility.',
      status: 'warning',
      heading: 'The document needs a clearer copy',
      description: 'This prepared result cannot establish the certificate contents. It leaves the values unknown instead of guessing them.',
      next: 'Ask for a clearer image or an original document. A specialist can review the submission if the applicant needs help.'
    }
  };

  const select = document.getElementById('document-sample');
  const result = document.getElementById('review-result');
  const notice = document.getElementById('review-notice');
  const heading = document.getElementById('review-heading');
  const description = document.getElementById('review-description');
  const next = document.getElementById('review-next-step');
  const status = document.getElementById('review-status');
  const specialist = document.getElementById('specialist-review');

  function selectedSample() {
    return samples[select.value] || samples.complete;
  }

  function resetResult(message) {
    result.hidden = true;
    specialist.disabled = false;
    specialist.textContent = 'Send to specialist review';
    heading.textContent = '';
    description.textContent = '';
    next.textContent = '';
    status.textContent = message;
  }

  function renderDocument() {
    const sample = selectedSample();
    document.getElementById('certificate-name').textContent = sample.name;
    document.getElementById('certificate-intro').textContent = sample.intro;
    document.getElementById('certificate-course').textContent = sample.course;
    document.getElementById('certificate-hours').textContent = sample.hours;
    document.getElementById('certificate-date').textContent = sample.date;
    document.getElementById('certificate-quality').textContent = sample.quality;
    resetResult('Sample changed. Select Review sample to see its prepared result.');
  }

  select.addEventListener('change', renderDocument);

  document.getElementById('review-sample').addEventListener('click', function () {
    const sample = selectedSample();
    notice.className = 'notice notice-' + sample.status;
    heading.textContent = sample.heading;
    description.textContent = sample.description;
    next.textContent = sample.next;
    specialist.disabled = false;
    specialist.textContent = 'Send to specialist review';
    result.hidden = false;
    status.textContent = 'Scripted result: ' + sample.heading + '. ' + sample.next;
  });

  specialist.addEventListener('click', function () {
    specialist.disabled = true;
    specialist.textContent = 'Marked for specialist review';
    status.textContent = 'Marked for specialist review in this demo. No document or message has been sent.';
  });

  document.getElementById('reset-review').addEventListener('click', function () {
    select.value = 'complete';
    renderDocument();
    resetResult('Example reset. Select Review sample to see the prepared result.');
  });
}());
