'use strict';

(function () {
  const viewer = document.querySelector('.capture-viewer');
  if (!viewer || typeof viewer.showModal !== 'function') return;
  const image = viewer.querySelector('#capture-image');
  const title = viewer.querySelector('#capture-title');
  const frame = viewer.querySelector('.capture-frame');
  const zoom = viewer.querySelector('#capture-zoom');

  function setZoom(enlarge) {
    frame.classList.toggle('zoom', enlarge);
    zoom.textContent = enlarge ? 'Fit image' : 'Zoom in';
    frame.scrollTo(0, 0);
  }

  for (const link of document.querySelectorAll('.capture a')) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', function (event) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      const source = link.querySelector('img');
      title.textContent = link.parentNode.querySelector('figcaption span').textContent;
      image.src = link.href;
      image.alt = source.alt;
      image.style.setProperty('--zoom-width', Number(source.getAttribute('width')) * 1.5 + 'px');
      setZoom(false);
      viewer.showModal();
    });
  }
  zoom.addEventListener('click', () => setZoom(!frame.classList.contains('zoom')));
  viewer.querySelector('#capture-close').addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', event => {
    if (event.target === viewer) viewer.close();
  });
}());
