/**
 * cPanel Phusion Passenger entry shim.
 *
 * cPanel's "Setup Node.js App" looks for `app.js` (or whatever you
 * configure as "Application startup file") in the application root.
 * This file simply requires the real server entry point so Passenger
 * picks it up.
 */
require('./backend/server.js');
