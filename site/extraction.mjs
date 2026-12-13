const scope = document.getElementById('scope');
const cases = Array.from(document.querySelectorAll('#ledger details'));
function filterCases() {
  let shown = 0;
  for (const item of cases) {
    item.hidden = scope.value === 'issues' && item.dataset.problem !== 'true';
    if (!item.hidden) shown++;
  }
  document.getElementById('shown').textContent = shown + ' of ' + cases.length + ' cases';
}
function showLinkedCase() {
  const selected = cases.find(item => '#' + item.id === location.hash);
  if (!selected) return;
  if (selected.hidden) {
    scope.value = 'all';
    filterCases();
  }
  selected.open = true;
  selected.scrollIntoView({block: 'start'});
}
document.getElementById('filters').hidden = false;
scope.addEventListener('change', filterCases);
window.addEventListener('hashchange', showLinkedCase);
filterCases();
showLinkedCase();
