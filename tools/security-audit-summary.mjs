import { readFileSync } from 'node:fs';
const report=JSON.parse(readFileSync('dependency-audit.json','utf8').replace(/^\uFEFF/,''));
const counts=report.metadata?.vulnerabilities ?? report.vulnerabilityCounts;
if (!counts || report.error) throw new Error('Audit absent ou incomplet');
console.log('AUDIT_COUNTS '+JSON.stringify(counts));
for(const a of Object.values(report.advisories ?? report.vulnerabilities ?? {})) {
  console.log('AUDIT_ADVISORY '+JSON.stringify({package:a.module_name??a.name,severity:a.severity,title:a.title,url:a.url,vulnerable:a.vulnerable_versions??a.range}));
}
