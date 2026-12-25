# tokei / wasm browser extension privacy policy

When you click **Analyze with tokei**, the extension reads the active tab URL to identify the public repository. You can also enter a public repository URL in the details view. The extension uses the repository identifier in HTTPS requests to the selected hosting provider and its file-serving endpoints to retrieve repository metadata and source files. These requests go directly from your browser to those services, which can receive standard connection information such as your IP address. The extension also requests language color metadata from `raw.githubusercontent.com`.

The extension analyzes the downloaded source files in your browser using WebAssembly. It stores the most recent completed result, including the repository identifier, commit, file names, and counts, together with appearance preferences in your browser profile. A completed analysis replaces the previous result. Removing the extension clears its local storage. CSV and JSON exports are saved through your browser when you request them.

The extension uses this data solely to provide the repository analysis and display its results. Its use of data complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies#user-data), including the Limited Use requirements.

For privacy questions, contact the developer through [GitHub Issues](https://github.com/kojix2/tokei-wasm/issues).
