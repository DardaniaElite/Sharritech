/* Admin panel enhancements: confirm dialogs, image previews, dropzone.
   Every action still works as a plain form without JavaScript. */
(function () {
  'use strict';

  /* --------------------------------------------------- confirm on submit */
  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      var message = form.getAttribute('data-confirm');
      if (message && !window.confirm(message)) event.preventDefault();
    });
  });

  /* --------------------------------------------------- image preview tiles */
  var input = document.querySelector('[data-image-input]');
  var tiles = document.querySelector('[data-image-tiles]');
  var dropzone = document.querySelector('[data-dropzone]');
  var objectUrls = [];

  function renderPreview(files) {
    if (!tiles) return;
    objectUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    objectUrls = [];

    tiles.querySelectorAll('[data-preview]').forEach(function (node) { node.remove(); });

    Array.prototype.slice.call(files, 0, 6).forEach(function (file) {
      if (!/^image\//.test(file.type)) return;
      var url = URL.createObjectURL(file);
      objectUrls.push(url);
      var tile = document.createElement('div');
      tile.className = 'image-tile';
      tile.setAttribute('data-preview', '');
      var img = document.createElement('img');
      img.src = url;
      img.alt = '';
      tile.appendChild(img);
      tiles.appendChild(tile);
    });
  }

  if (input) {
    input.addEventListener('change', function () {
      renderPreview(input.files);
      if (tiles) tiles.setAttribute('data-pending', String(input.files.length));
    });
  }

  if (dropzone && input) {
    ['dragenter', 'dragover'].forEach(function (type) {
      dropzone.addEventListener(type, function (event) {
        event.preventDefault();
        dropzone.classList.add('drag');
      });
    });
    ['dragleave', 'drop'].forEach(function (type) {
      dropzone.addEventListener(type, function (event) {
        event.preventDefault();
        dropzone.classList.remove('drag');
      });
    });
    dropzone.addEventListener('drop', function (event) {
      if (event.dataTransfer && event.dataTransfer.files.length) {
        input.files = event.dataTransfer.files;
        renderPreview(input.files);
      }
    });
  }

  /* ------------------------------------------------ generic form guard */
  var dirtyForms = [];
  document.querySelectorAll('form[method="post"]').forEach(function (form) {
    var dirty = false;
    form.addEventListener('input', function () { dirty = true; });
    form.addEventListener('submit', function () {
      dirty = false;
      form.setAttribute('data-submitting', 'true');
      var buttons = form.querySelectorAll('button[type="submit"]');
      buttons.forEach(function (button) {
        button.disabled = true;
        button.style.opacity = '0.6';
      });
    });
    dirtyForms.push({ form: form, isDirty: function () { return dirty; } });
  });

  window.addEventListener('beforeunload', function (event) {
    var anyDirty = dirtyForms.some(function (entry) {
      return entry.isDirty() && entry.form.getAttribute('data-submitting') !== 'true';
    });
    if (anyDirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  /* ------------------------------------ show filename feedback on upload */
  if (input && dropzone) {
    input.addEventListener('change', function () {
      var label = dropzone.querySelector('b');
      if (!label) return;
      var count = input.files.length;
      if (count > 0) {
        label.textContent = count === 1
          ? input.files[0].name
          : count + ' foto të zgjedhura';
      }
    });
  }
})();
