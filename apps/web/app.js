// Source analysis runs in worker.js; this module handles input, results and exports.
import './appearance.js';
import {isExcluded} from './exclude.js';
import {parseRepository, repositoryFileURL} from './repositories.js';
import {languageColor, loadLanguageColors} from './language-colors.js';
const $ = (sel) => document.querySelector(sel);
const fmt = (value) => Number(value || 0).toLocaleString('en-US');
const repositoryInput = $('#repo-url');
const sourceControls = ['analyze-button', 'refresh', 'folder-input', 'files-input', 'choose-folder', 'choose-files'].map(id => $(`#${id}`)).filter(Boolean);
let worker;
let busy = false;
let activeRequest = 0;
let current = null;
let repositoryHandler = startWebRepository;
let sortKey = 'code';
let sortDesc = true;
let searchQuery = '';
const expanded = new Set();

loadLanguageColors().then(() => {
  for (const element of document.querySelectorAll('[data-language]')) {
    element.style.setProperty('--language-color', languageColor(element.dataset.language));
  }
});

function setTab(name) {
  for (const choice of ['github', 'local']) {
    const selected = choice === name;
    if (!$(`#tab-${choice}`)) continue;
    $(`#tab-${choice}`).setAttribute('aria-selected', String(selected));
    $(`#tab-${choice}`).tabIndex = selected ? 0 : -1;
    $(`#${choice}-panel`).classList.toggle('hidden', !selected);
  }
}
$('#tab-github')?.addEventListener('click', () => setTab('github'));
$('#tab-local')?.addEventListener('click', () => setTab('local'));
$('.tabs')?.addEventListener('keydown', ev => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
  ev.preventDefault();
  const name = ev.key === 'Home' ? 'github' : ev.key === 'End' ? 'local' :
    $('#tab-github').getAttribute('aria-selected') === 'true' ? 'local' : 'github';
  setTab(name); $(`#tab-${name}`).focus();
});

function setBusy(value) {
  busy = value;
  $('#progress-box').classList.toggle('hidden', !value);
  for (const control of sourceControls) control.disabled = value;
  $('#drop-zone')?.setAttribute('aria-busy', String(value));
}
function startProgress(label) {
  setBusy(true);
  $('#error-alert').classList.add('hidden');
  $('#progress-label').textContent = label;
  $('#progress-count').textContent = '';
  $('#progress-fill').removeAttribute('value');
  $('#activity-status').textContent = label;
}
function showError(message) {
  setBusy(false);
  $('#error-alert').textContent = message;
  $('#error-alert').classList.remove('hidden');
}
function run(message) {
  if (busy) return;
  startProgress('Starting analysis…');
  const id = ++activeRequest;
  try {
    if (!worker) {
      worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
      worker.addEventListener('message', onWorkerMessage);
      const failed = () => {
        worker?.terminate(); worker = null; activeRequest++;
        showError('The analysis engine could not be loaded. Reload the page and try again.');
      };
      worker.addEventListener('error', failed);
      worker.addEventListener('messageerror', failed);
    }
    worker.postMessage({...message, id});
  } catch (err) {showError(err.message);}
}
function startWebRepository(input) {
  let repository;
  try {repository = parseRepository(input);}
  catch {return showError('The web app supports public GitHub repositories. Enter a repository URL or owner/repository.');}
  if (repository.provider !== 'github') return showError('The web app supports public GitHub repositories. Use local files for other sources.');
  runRepository(repository);
}
$('#github-form')?.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if ($('#analyze-button').disabled) return;
  repositoryHandler(repositoryInput.value);
});
function runFiles(files) {
  if (files?.length && !busy) {
    setTab('local');
    run({type: 'local', files});
  }
}
for (const kind of ['folder', 'files']) {
  $(`#choose-${kind}`)?.addEventListener('click', () => $(`#${kind}-input`).click());
  $(`#${kind}-input`)?.addEventListener('change', ev => {
    runFiles(Array.from(ev.target.files, file => ({file, path: file.webkitRelativePath || file.name})));
    ev.target.value = '';
  });
}
$('#cancel').addEventListener('click', () => {
  activeRequest++; worker?.terminate(); worker = null;
  setBusy(false); $('#activity-status').textContent = 'Analysis canceled.';
});
function onWorkerMessage({data}) {
  if (!busy || data.id !== activeRequest) return;
  if (data.type === 'progress') {
    $('#progress-label').textContent = data.label;
    $('#progress-count').textContent = data.total ? `${fmt(data.done)} / ${fmt(data.total)} files` : '';
    if (data.total) $('#progress-fill').value = 100 * data.done / data.total;
    else $('#progress-fill').removeAttribute('value');
  } else if (data.type === 'error') {
    showError(data.message);
  } else if (data.type === 'result') {
    restoreResult(data.data);
    document.dispatchEvent(new CustomEvent('analysis-result', {detail: current}));
  }
}

// Read folder entries in batches: readEntries may return only part of a folder.
async function readDroppedEntry(entry, records, request) {
  if (request !== activeRequest) return;
  const path = entry.fullPath.replace(/^\//, '');
  if (isExcluded(entry.isDirectory ? `${path}/_` : path)) return;
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    records.push({file, path});
    $('#progress-count').textContent = `${fmt(records.length)} files found`;
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      if (request !== activeRequest) return;
      const entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!entries.length) break;
      for (const child of entries) await readDroppedEntry(child, records, request);
    }
  }
}
const dropZone = $('#drop-zone');
for (const event of ['dragenter', 'dragover']) dropZone?.addEventListener(event, ev => {
  ev.preventDefault(); if (!busy) dropZone.classList.add('drag-over');
});
dropZone?.addEventListener('dragleave', ev => {if (!dropZone.contains(ev.relatedTarget)) dropZone.classList.remove('drag-over');});
dropZone?.addEventListener('drop', async ev => {
  ev.preventDefault(); dropZone.classList.remove('drag-over');
  if (busy) return;
  // Capture drag data before any await. Directories use the entries API, while
  // individual files are available directly on their data transfer item.
  const sources = Array.from(ev.dataTransfer.items, item => {
    const entry = item.webkitGetAsEntry();
    return entry?.isDirectory ? {directory: entry} : {file: item.getAsFile()};
  });
  const request = ++activeRequest;
  startProgress('Reading dropped files…');
  try {
    const records = [];
    for (const {directory, file} of sources) {
      if (request !== activeRequest) return;
      if (directory) await readDroppedEntry(directory, records, request);
      else if (file && !isExcluded(file.name)) records.push({file, path: file.name});
    }
    if (request !== activeRequest) return;
    setBusy(false);
    if (records.length) runFiles(records);
    else showError('Drop a folder or source files to analyze.');
  } catch (err) {if (request === activeRequest) showError(`Could not read dropped files: ${err.message}`);}
});
// Prevent the browser from navigating away when a file misses the drop area.
for (const name of ['dragover', 'drop']) window.addEventListener(name, ev => {
  if (Array.from(ev.dataTransfer?.types || []).includes('Files')) ev.preventDefault();
});

function lineTotal(stat) {return stat.code + stat.comments + stat.blanks;}
function languageEntries() {return Object.entries(current.results).filter(([name]) => name !== 'Total');}
function showResults() {
  if (!current) return;
  const {title, detail, results, warnings, skipped, analyzedAt} = current;
  const total = results.Total;
  $('#results-title').textContent = title;
  const isPopup = document.documentElement.dataset.extensionView === 'popup';
  const at = isPopup ? '' : new Date(analyzedAt).toLocaleString();
  $('#results-subtitle').textContent = [detail?.ref, at, skipped ? `${fmt(skipped)} omitted` : ''].filter(Boolean).join(' · ');
  $('#stat-code').textContent = fmt(total.code);
  $('#stat-languages').textContent = fmt(languageEntries().length);
  $('#stat-files').textContent = fmt(total.files);
  $('#stat-lines').textContent = fmt(lineTotal(total));
  $('#activity-status').textContent = `Analysis complete. ${fmt(total.files)} files, ${fmt(total.code)} lines of code.`;
  const note = $('#warning-box');
  if (warnings.length) {note.textContent = warnings.join(' '); note.classList.remove('hidden');}
  else note.classList.add('hidden');
  $('#results').classList.remove('hidden');
  renderTable(); renderCharts();
  if (!isPopup) {
    $('#results').scrollIntoView({behavior: 'smooth', block: 'start'});
  }
}

function createCell(value, parent, tag='td') {
  const cell = document.createElement(tag);
  cell.textContent = typeof value === 'number' ? fmt(value) : value;
  parent.append(cell);
  return cell;
}
function renderDetails(container, reports) {
  const table = document.createElement('table'); table.className = 'details-table';
  const head = table.createTHead().insertRow();
  for (const label of ['File', 'Code', 'Comments', 'Blanks', 'Total']) createCell(label, head, 'th');
  const tbody = table.createTBody();
  for (const report of reports) {
    const row = tbody.insertRow();
    const cell = row.insertCell();
    if (current.detail) {
      const link = document.createElement('a');
      link.href = repositoryFileURL(current.detail, report.name);
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = report.name;
      cell.append(link);
    } else cell.textContent = report.name;
    for (const key of ['code','comments','blanks']) createCell(report.stats[key], row);
    createCell(lineTotal(report.stats), row);
  }
  container.append(table);
}
function renderTable() {
  if (!current) return;
  const tbody = $('#language-rows'); tbody.replaceChildren();
  const sorted = languageEntries().filter(([name, stat]) => !searchQuery || name.toLowerCase().includes(searchQuery) ||
    stat.reports.some((report) => report.name.toLowerCase().includes(searchQuery)));
  sorted.sort((a,b) => {
    const key = sortKey;
    const va = key === 'name' ? a[0] : key === 'files' ? a[1].reports.length : key === 'total' ? lineTotal(a[1]) : a[1][key];
    const vb = key === 'name' ? b[0] : key === 'files' ? b[1].reports.length : key === 'total' ? lineTotal(b[1]) : b[1][key];
    const diff = typeof va === 'string' ? va.localeCompare(vb) : va-vb;
    return sortDesc ? -diff : diff;
  });
  for (const button of document.querySelectorAll('[data-sort]')) {
    const selected = button.dataset.sort === sortKey;
    button.parentElement.setAttribute('aria-sort', selected ? (sortDesc ? 'descending' : 'ascending') : 'none');
  }
  for (const [name, stat] of sorted) {
    const row = document.createElement('tr'); row.className = 'language-row';
    row.style.setProperty('--language-color', languageColor(name));
    const isOpen = expanded.has(name);
    row.tabIndex = 0;
    row.setAttribute('aria-expanded', String(isOpen));
    row.dataset.language = name;
    const first = row.insertCell();
    const swatch = document.createElement('span'); swatch.className = 'language-swatch';
    swatch.setAttribute('aria-hidden', 'true'); first.append(swatch);
    const strong = document.createElement('strong'); strong.textContent = name; first.append(strong);
    for (const value of [stat.reports.length,stat.code,stat.comments,stat.blanks,lineTotal(stat)]) createCell(value,row);
    tbody.append(row);
    if (isOpen) {
      const details = tbody.insertRow(); details.className = 'details-row';
      const cell = details.insertCell(); cell.colSpan = 6;
      renderDetails(cell, stat.reports.filter(report => !searchQuery ||
        name.toLowerCase().includes(searchQuery) || report.name.toLowerCase().includes(searchQuery)));
    }
  }
  if (!sorted.length) {
    const cell = tbody.insertRow().insertCell(); cell.colSpan = 6; cell.className = 'empty-state';
    cell.textContent = 'No matching languages or files.';
  }
  const foot = $('#table-foot'); foot.replaceChildren();
  const final = foot.insertRow(); final.className = 'total-row';
  const t = current.results.Total;
  for (const value of ['TOTAL',t.files,t.code,t.comments,t.blanks,lineTotal(t)]) createCell(value,final,'th');
}
function toggleLanguage(event) {
  const row = event.target.closest('.language-row');
  if (!row || (event.type === 'keydown' && !['Enter', ' '].includes(event.key))) return;
  event.preventDefault();
  const name = row.dataset.language;
  if (expanded.has(name)) expanded.delete(name); else expanded.add(name);
  renderTable();
  Array.from($('#language-rows').querySelectorAll('.language-row')).find(row => row.dataset.language === name)?.focus({preventScroll: true});
}
$('#language-rows').addEventListener('click', toggleLanguage);
$('#language-rows').addEventListener('keydown', toggleLanguage);
$('#language-search').addEventListener('input', (e) => {
  searchQuery = e.target.value.trim().toLowerCase();
  expanded.clear();
  if (searchQuery && current) for (const [name, stat] of languageEntries()) {
    if (stat.reports.some(r => r.name.toLowerCase().includes(searchQuery))) expanded.add(name);
  }
  renderTable();
});
$('#language-table thead').addEventListener('click', (e) => {
  const button = e.target.closest('[data-sort]'); if (!button) return;
  if (sortKey === button.dataset.sort) sortDesc = !sortDesc;
  else {sortKey = button.dataset.sort;sortDesc = sortKey !== 'name';}
  renderTable();
});

function renderCharts() {
  const languages = languageEntries().sort((a, b) => b[1].code - a[1].code).slice(0, 8);
  const maxCode = Math.max(1, ...languages.map(([, stats]) => stats.code));
  $('#language-chart').replaceChildren(...languages.map(([name, stats]) => {
    const row = document.createElement('li');
    row.dataset.language = name;
    row.style.setProperty('--language-color', languageColor(name));
    row.setAttribute('aria-label', `${name}: ${fmt(stats.code)} lines of code`);
    const label = document.createElement('span');
    label.className = 'chart-language'; label.textContent = name; label.title = name;
    const track = document.createElement('span'); track.className = 'bar-track';
    track.setAttribute('aria-hidden', 'true');
    const bar = document.createElement('span'); bar.style.width = `${100 * stats.code / maxCode}%`;
    track.append(bar);
    const value = document.createElement('span'); value.className = 'chart-value'; value.textContent = fmt(stats.code);
    row.append(label, track, value);
    return row;
  }));

  const total = current.results.Total;
  const lines = lineTotal(total);
  const items = [['Code', total.code, '#555'], ['Comments', total.comments, '#aaa'], ['Blanks', total.blanks, '#e3e3e3']];
  const labels = [];
  const stops = [];
  let position = 0;
  $('#composition-legend').replaceChildren(...items.map(([label, value, color]) => {
    const share = lines ? 100 * value / lines : 0;
    stops.push(`${color} ${position}% ${position + share}%`);
    position += share;
    labels.push(`${label} ${Math.round(share)}%`);
    const row = document.createElement('li');
    const swatch = document.createElement('i'); swatch.style.background = color;
    swatch.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span'); name.textContent = label;
    const count = document.createElement('strong'); count.textContent = fmt(value);
    const percent = document.createElement('small'); percent.textContent = `${Math.round(share)}%`;
    row.append(swatch, name, count, percent);
    return row;
  }));
  $('#composition-chart').style.background = lines ? `conic-gradient(${stops.join(', ')})` : '#eee';
  $('#composition-chart').setAttribute('aria-label', labels.join(' · '));
  $('#chart-lines').textContent = fmt(lines);
}

function downloadBlob(content, filename, type) {
  const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function safeName(name){return name.replace(/[^\w.-]+/g,'-').slice(0,100) || 'repository';}
$('#download-json').addEventListener('click',()=>{
  if(!current)return;
  downloadBlob(JSON.stringify(current,null,2),`${safeName(current.title)}-tokei.json`,'application/json');
});
$('#download-csv').addEventListener('click',()=>{
  if(!current)return;
  const records=[['Language','File','Code','Comments','Blanks','Total']];
  for(const [name,stat] of languageEntries()){
    for(const report of stat.reports) records.push([name,report.name,report.stats.code,report.stats.comments,report.stats.blanks,lineTotal(report.stats)]);
  }
  const csv=records.map(row=>row.map(value=>{
    const text = typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : String(value);
    return `"${text.replace(/"/g,'""')}"`;
  }).join(',')).join('\r\n');
  downloadBlob('\ufeff'+csv,`${safeName(current.title)}-files.csv`,'text/csv;charset=utf-8');
});

// Bookmarkable links work on project pages: https://owner.github.io/project/?repo=owner/repository
export function setRepositoryHandler(handler) {repositoryHandler = handler;}
export function runRepository(repository) {run({type: 'repository', repository});}
export {showError};

export function restoreResult(data) {
  setBusy(false); current = data; expanded.clear();
  sortKey = 'code'; sortDesc = true; searchQuery = '';
  $('#language-search').value = '';
  setTab(data.detail ? 'github' : 'local');
  if (data.detail && repositoryInput) repositoryInput.value = data.detail.input;
  showResults();
}

const initialRepo = new URLSearchParams(location.search).get('repo');
if (initialRepo && !document.documentElement.dataset.extensionView) {
  repositoryInput.value = initialRepo;
  startWebRepository(initialRepo);
}
