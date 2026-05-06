// Run as Administrator: node service-install.js
const { Service } = require('node-windows');
const path = require('path');

const svc = new Service({
  name: 'Google Home Controller',
  description: 'Google Home / Nest device controller web app',
  script: path.join(__dirname, 'server.js'),
  // Restart up to 5 times on crash, waiting 2s between attempts
  wait: 2,
  grow: 0.5,
  maxRestarts: 5,
});

svc.on('install', () => {
  console.log('Service installed. Starting...');
  svc.start();
  console.log('Done. The app will now start automatically on every boot.');
  console.log('Access it at http://localhost:3000');
});

svc.on('alreadyinstalled', () => {
  console.log('Service is already installed.');
  console.log('To reinstall, run: node service-uninstall.js  then re-run this script.');
});

svc.on('error', (err) => console.error('Service error:', err));

console.log('Installing Windows service...');
svc.install();
