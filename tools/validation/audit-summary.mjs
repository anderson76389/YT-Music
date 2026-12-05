import { readFileSync } from 'node:fs';
const raw = readFileSync('dependency-audit.json', 'utf8').replace(/^\uFEFF/, '');
let report;
try { report = JSON.parse(raw); }
catch { console.error('Audit non interpretable (registre ou sortie CLI)'); process.exit(1); }
const entries = Object.values(report.advisories ?? report.vulnerabilities ?? {});
const summary = report.metadata?.vulnerabilities ?? report.vulnerabilityCounts ?? {};
console.log('AUDIT_COUNTS ' + JSON.stringify(summary));
for (const item of entries) {
  console.log('AUDIT_ADVISORY ' + JSON.stringify({
    package: item.module_name ?? item.name,
    severity: item.severity,
    title: item.title,
    url: item.url,
    vulnerable: item.vulnerable_versions ?? item.range,
  }));
}
if (report.error || (!report.metadata && !report.advisories && !report.vulnerabilities)) {
  console.error('Audit incomplet : ' + JSON.stringify(report.error ?? report.message ?? 'format inconnu'));
  process.exitCode = 1;
}
