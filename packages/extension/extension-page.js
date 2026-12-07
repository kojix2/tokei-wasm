import {restoreResult, setRepositoryHandler, runRepository, showError} from './app.js';
import {readResult, saveResult, recentResult} from './results.js';
import {parseRepository, repositoryFromURL} from './repositories.js';

const api = globalThis.browser || globalThis.chrome;
const isPopup = document.documentElement.dataset.extensionView === 'popup';
let saved = readResult();
if (saved && !repositoryFromURL(saved.data.detail.url)) saved = null;
let completed = null;
const params = new URLSearchParams(location.search);

function showPopupMessage(text) {
  const message = document.querySelector('#popup-message');
  message.textContent = text;
  message.classList.toggle('hidden', !text);
}

function startRepository(input) {
  try {runRepository(parseRepository(input));}
  catch (error) {showError(error.message);}
}
setRepositoryHandler(startRepository);

document.addEventListener('analysis-result', ({detail}) => {
  completed = detail;
  saved = saveResult(detail);
  if (isPopup) showPopupMessage(saved ? '' : 'Results could not be saved. Reopening will start a new analysis.');
});

if (isPopup) {
  const button = document.querySelector('#open-details');
  const refresh = document.querySelector('#refresh');
  let repository = null;
  refresh.addEventListener('click', () => {
    if (!repository) return;
    showPopupMessage('');
    startRepository(repository);
  });
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      // Save again so another view cannot replace the result before handoff.
      if (completed) saved = saveResult(completed);
      const busy = !document.querySelector('#progress-box').classList.contains('hidden');
      const url = new URL(api.runtime.getURL('index.html'));
      if (repository) url.searchParams.set('repo', repository);
      if (!busy && completed && saved?.data === completed) url.searchParams.set('result', saved.id);
      await api.tabs.create({url: url.href});
      window.close();
    } catch {
      showPopupMessage('Could not open the detail tab. Please try again.');
      button.disabled = false;
    }
  });
  try {
    const [tab] = await api.tabs.query({active: true, currentWindow: true});
    repository = repositoryFromURL(tab?.url);
    if (!repository) {
      showPopupMessage('Open a supported public repository to view its metrics.');
    } else if (recentResult(saved, repository)) {
      completed = saved.data;
      restoreResult(completed);
    } else startRepository(repository);
  } catch {
    showPopupMessage('Could not read the active tab. Reopen the popup to try again.');
  }
} else {
  if (params.get('result') && params.get('result') === saved?.id && saved.data.detail) {
    restoreResult(saved.data);
  } else if (params.get('repo')) {
    document.querySelector('#repo-url').value = params.get('repo');
    startRepository(params.get('repo'));
  }
}
