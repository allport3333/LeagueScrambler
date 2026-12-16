'use strict';

(function () {
  const viewer = document.querySelector('.capture-viewer');
  if (!viewer || typeof viewer.showModal !== 'function') return;
  const links = Array.from(document.querySelectorAll('.capture a'));
  const image = viewer.querySelector('#capture-image');
  const title = viewer.querySelector('#capture-title');
  const frame = viewer.querySelector('.capture-frame');
  const zoom = viewer.querySelector('#capture-zoom');
  const count = viewer.querySelector('#capture-count');
  let current = 0;

  function setZoom(enlarge) {
    frame.classList.toggle('zoom', enlarge);
    zoom.textContent = enlarge ? 'Fit image' : 'Zoom in';
    frame.scrollTo(0, 0);
  }

  function display(index) {
    current = (index + links.length) % links.length;
    const link = links[current];
    const source = link.querySelector('img');
    title.textContent = link.parentNode.querySelector('figcaption span').textContent;
    image.src = link.href;
    image.alt = source.alt;
    count.textContent = (current + 1) + ' of ' + links.length;
    const width = Number(source.getAttribute('width'));
    image.style.setProperty('--zoom-width', (width > 1600 ? width : width * 1.5) + 'px');
    setZoom(false);
  }

  links.forEach(function (link, index) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', function (event) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      display(index);
      viewer.showModal();
    });
  });
  zoom.addEventListener('click', () => setZoom(!frame.classList.contains('zoom')));
  viewer.querySelector('#capture-close').addEventListener('click', () => viewer.close());
  viewer.querySelector('#previous-capture').addEventListener('click', () => display(current - 1));
  viewer.querySelector('#next-capture').addEventListener('click', () => display(current + 1));
  viewer.addEventListener('keydown', event => {
    if (frame.classList.contains('zoom') || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    display(current + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  viewer.addEventListener('click', event => {
    if (event.target === viewer) viewer.close();
  });
}());
