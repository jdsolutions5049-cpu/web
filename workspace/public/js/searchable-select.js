(function () {
  function enhanceSelect(selectEl) {
    if (!selectEl || selectEl.dataset.wsSearchReady === '1' || selectEl.multiple) return;
    if (selectEl.options.length < 2) return;
    selectEl.dataset.wsSearchReady = '1';

    var wrap = document.createElement('div');
    wrap.className = 'ws-search-select';
    wrap.style.position = 'relative';

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'ws-search-select-input';
    input.placeholder = selectEl.dataset.searchPlaceholder || 'Search & filter options...';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', input.placeholder);
    input.style.cssText = 'width:100%;margin-bottom:4px;padding:6px 28px 6px 10px;border:1px solid var(--ws-border, #d8e8ee);border-radius:8px;font-size:12.5px;background:#fff;';

    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = '×';
    clearBtn.title = 'Clear search';
    clearBtn.style.cssText = 'position:absolute;right:6px;top:4px;border:none;background:transparent;cursor:pointer;font-size:15px;color:#527080;display:none;';

    selectEl.parentNode.insertBefore(wrap, selectEl);
    wrap.appendChild(input);
    wrap.appendChild(clearBtn);
    wrap.appendChild(selectEl);

    function applySearch() {
      var q = input.value.trim().toLowerCase();
      clearBtn.style.display = q ? 'inline-block' : 'none';
      var visibleCount = 0;
      Array.from(selectEl.options).forEach(function (opt, idx) {
        if (idx === 0 && !opt.value) {
          opt.dataset.searchHidden = '0';
          return;
        }
        if (opt.hidden && opt.dataset.searchHidden !== '1') return;
        var text = (opt.textContent || '').toLowerCase();
        var match = !q || text.indexOf(q) !== -1;
        opt.hidden = !match;
        opt.dataset.searchHidden = match ? '0' : '1';
        if (match) visibleCount += 1;
      });
      var emptyOpt = selectEl.querySelector('option[data-ws-empty="1"]');
      if (q && visibleCount === 0) {
        if (!emptyOpt) {
          emptyOpt = document.createElement('option');
          emptyOpt.value = '';
          emptyOpt.disabled = true;
          emptyOpt.dataset.wsEmpty = '1';
          emptyOpt.textContent = 'No matching options found';
          selectEl.appendChild(emptyOpt);
        }
      } else if (emptyOpt) {
        emptyOpt.remove();
      }
    }

    input.addEventListener('input', applySearch);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        input.value = '';
        applySearch();
      }
    });
    clearBtn.addEventListener('click', function () {
      input.value = '';
      applySearch();
      input.focus();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('select[data-searchable="true"]').forEach(enhanceSelect);
  });
})();
