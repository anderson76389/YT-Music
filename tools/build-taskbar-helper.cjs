const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = ({ electronPlatformName, appOutDir }) => {
  if (electronPlatformName !== 'win32') return;
  const output = path.join(appOutDir, 'resources', 'taskbar-window.exe');
  const source = path.join(__dirname, 'TaskbarWindow.cs');
  if (process.platform === 'win32') {
    const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    execFileSync(compiler, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/out:' + output, source]);
  } else {
    execFileSync('mcs', ['-target:winexe', '-platform:x64', '-optimize+', '-out:' + output, source]);
  }
};
