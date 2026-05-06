// Run as Administrator: node service-uninstall.js
const { Service } = require('node-windows');
const path = require('path');

const svc = new Service({
  name: 'Google Home Controller',
  script: path.join(__dirname, 'server.js'),
});

svc.on('uninstall', () => console.log('Service removed successfully.'));
svc.on('error', (err) => console.error('Service error:', err));

console.log('Removing Windows service...');
svc.uninstall();
