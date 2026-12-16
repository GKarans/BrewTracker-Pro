// Presentation-only enhancements: no batch or measurement writes.
export function enhanceAccessibleUi(root) {
  root.querySelectorAll('.chart-plot').forEach((plot) => {
    let activePointer = null;
    const showNearestMeasuredPoint = (event) => {
      const points = [...plot.querySelectorAll('[data-chart-point]')];
      if (!points.length) return;
      const rect = plot.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
      const day = ratio * Number(plot.dataset.chartMaxDay || 1);
      const nearest = points.reduce((best, point) => Math.abs(Number(point.dataset.chartDay) - day) < Math.abs(Number(best.dataset.chartDay) - day) ? point : best, points[0]);
      nearest.closest('.analysis-metric-card')?.querySelector('.chart-readout')?.replaceChildren(document.createTextNode(nearest.dataset.chartPoint));
    };
    plot.addEventListener('pointerdown', (event) => {
      activePointer = event.pointerId;
      if (event.isTrusted) plot.setPointerCapture?.(event.pointerId);
      showNearestMeasuredPoint(event);
    });
    plot.addEventListener('pointermove', (event) => { if (activePointer === event.pointerId || event.pointerType === 'mouse') showNearestMeasuredPoint(event); });
    const release = (event) => { if (activePointer === event.pointerId) activePointer = null; };
    plot.addEventListener('pointerup', release);
    plot.addEventListener('pointercancel', release);
  });
  root.querySelectorAll('[data-chart-point]').forEach((point) => {
    const show = () => {
      const readout = point.closest('.analysis-metric-card')?.querySelector('.chart-readout');
      if (readout) readout.textContent = point.dataset.chartPoint;
    };
    point.addEventListener('pointerenter', show);
    point.addEventListener('focus', show);
    point.addEventListener('click', show);
  });
  root.querySelectorAll('.field').forEach((field, index) => {
    const label = field.querySelector('label');
    const input = field.querySelector('input:not([type="checkbox"]), select, textarea');
    if (!label || !input || label.contains(input)) return;
    input.id ||= `field-${input.name || 'value'}-${index}`;
    label.htmlFor = input.id;
  });
  root.querySelectorAll('[data-open-batch]').forEach((card) => {
    if (card.tagName === 'BUTTON') return;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.addEventListener('keydown', (event) => {
      if (event.target !== card || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      card.click();
    });
  });
  root.querySelectorAll('nav [data-route]').forEach((button) => {
    if (button.classList.contains('active')) button.setAttribute('aria-current', 'page');
  });
  root.querySelectorAll('.table-wrap table').forEach((table) => {
    const labels = [...table.querySelectorAll('thead th')].map((cell) => cell.textContent);
    table.querySelectorAll('tbody tr').forEach((row) => {
      if (row.children.length !== labels.length) return;
      [...row.children].forEach((cell, index) => { cell.dataset.label = labels[index]; });
    });
  });
  root.querySelectorAll('.form-error').forEach((node) => node.setAttribute('role', 'alert'));
}
