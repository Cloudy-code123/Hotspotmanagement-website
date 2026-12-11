export const EXAMPLE_DEVICES = [
  { id: 'example-01', name: 'Classroom Laptop', ip: '192.0.2.11', mac: '02:00:00:00:00:11', status: 'Demo · video conference', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 4.8 },
  { id: 'example-02', name: 'Conference Room Display', ip: '192.0.2.12', mac: '02:00:00:00:00:12', status: 'Demo · class stream', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 2.1 },
  { id: 'example-03', name: 'Lab Workstation 03', ip: '192.0.2.13', mac: '02:00:00:00:00:13', status: 'Demo · file transfer', source: 'DEMO MODE', connectionType: 'Ethernet', bandwidthMbps: 8.6 },
  { id: 'example-04', name: 'Student Tablet 04', ip: '192.0.2.14', mac: '02:00:00:00:00:14', status: 'Demo · learning portal', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 1.7 },
  { id: 'example-05', name: 'Office Printer', ip: '192.0.2.15', mac: '02:00:00:00:00:15', status: 'Demo · print job', source: 'DEMO MODE', connectionType: 'Ethernet', bandwidthMbps: 0.3 },
  { id: 'example-06', name: 'Media Room Streamer', ip: '192.0.2.16', mac: '02:00:00:00:00:16', status: 'Demo · media stream', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 6.2 },
  { id: 'example-07', name: 'Guest Phone 07', ip: '192.0.2.17', mac: '02:00:00:00:00:17', status: 'Demo · background sync', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 1.1 },
  { id: 'example-08', name: 'Hallway Security Camera', ip: '192.0.2.18', mac: '02:00:00:00:00:18', status: 'Demo · camera stream', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 2.4 },
  { id: 'example-09', name: 'Operations Desktop', ip: '192.0.2.19', mac: '02:00:00:00:00:19', status: 'Demo · cloud backup', source: 'DEMO MODE', connectionType: 'Ethernet', bandwidthMbps: 5.3 },
  { id: 'example-10', name: 'Reception Smart Speaker', ip: '192.0.2.20', mac: '02:00:00:00:00:20', status: 'Demo · voice assistant', source: 'DEMO MODE', connectionType: 'Wi-Fi', bandwidthMbps: 0.2 },
];

export const EXAMPLE_TRAFFIC = [
  { id: 'flow-01', device: 'Classroom Laptop', sourceIp: '192.0.2.11', destination: '198.51.100.20', application: 'Video conference', protocol: 'UDP / RTP', direction: 'Upload', rateMbps: 4.8, priority: 'High' },
  { id: 'flow-02', device: 'Conference Room Display', sourceIp: '192.0.2.12', destination: '198.51.100.21', application: 'Class stream', protocol: 'HTTPS', direction: 'Download', rateMbps: 2.1, priority: 'High' },
  { id: 'flow-03', device: 'Lab Workstation 03', sourceIp: '192.0.2.13', destination: '198.51.100.22', application: 'File transfer', protocol: 'TCP', direction: 'Download', rateMbps: 8.6, priority: 'Normal' },
  { id: 'flow-04', device: 'Student Tablet 04', sourceIp: '192.0.2.14', destination: '198.51.100.23', application: 'Learning portal', protocol: 'HTTPS', direction: 'Download', rateMbps: 1.7, priority: 'High' },
  { id: 'flow-05', device: 'Office Printer', sourceIp: '192.0.2.15', destination: '198.51.100.24', application: 'Print job', protocol: 'IPP / TCP', direction: 'Upload', rateMbps: 0.3, priority: 'Normal' },
  { id: 'flow-06', device: 'Media Room Streamer', sourceIp: '192.0.2.16', destination: '198.51.100.25', application: 'Media stream', protocol: 'QUIC / UDP', direction: 'Download', rateMbps: 6.2, priority: 'Normal' },
  { id: 'flow-07', device: 'Guest Phone 07', sourceIp: '192.0.2.17', destination: '198.51.100.26', application: 'Background sync', protocol: 'HTTPS', direction: 'Upload', rateMbps: 1.1, priority: 'Low' },
  { id: 'flow-08', device: 'Hallway Security Camera', sourceIp: '192.0.2.18', destination: '198.51.100.27', application: 'Camera stream', protocol: 'RTSP / UDP', direction: 'Upload', rateMbps: 2.4, priority: 'Normal' },
  { id: 'flow-09', device: 'Operations Desktop', sourceIp: '192.0.2.19', destination: '198.51.100.28', application: 'Cloud backup', protocol: 'TCP / TLS', direction: 'Upload', rateMbps: 5.3, priority: 'Low' },
  { id: 'flow-10', device: 'Reception Smart Speaker', sourceIp: '192.0.2.20', destination: '198.51.100.29', application: 'Voice assistant', protocol: 'HTTPS', direction: 'Upload', rateMbps: 0.2, priority: 'High' },
];
