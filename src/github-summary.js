// Filenames originate in the scanned repository; escape Markdown delimiters,
// HTML, and line breaks so a path cannot inject content into the summary.
function escapeFile(file) {
  return file.replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/[&<>|\\`*_\[\]()!~]/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** A compact GitHub Actions job summary containing counts, not finding details. */
export function toGitHubSummary(result) {
  const files = new Map();
  for (const issue of result.issues) {
    if (!files.has(issue.file)) files.set(issue.file, { errors: 0, warnings: 0 });
    const counts = files.get(issue.file);
    if (issue.severity === 'error') counts.errors += 1;
    else if (issue.severity === 'warning') counts.warnings += 1;
  }

  const rows = [
    '',
    '## envlint summary',
    '',
    '| File | Errors | Warnings |',
    '| --- | ---: | ---: |',
  ];
  for (const file of [...files.keys()].sort()) {
    const { errors, warnings } = files.get(file);
    rows.push(`| <code>${escapeFile(file)}</code> | ${errors} | ${warnings} |`);
  }
  rows.push(`| **Total** | ${result.summary.errors} | ${result.summary.warnings} |`, '');
  return rows.join('\n') + '\n';
}
