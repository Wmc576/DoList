import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import Widget from './components/Widget';
import Panel from './components/Panel';
import ScreenshotOverlay from './components/ScreenshotOverlay';
import ReminderPopup from './components/ReminderPopup';
import ErrorBoundary from './components/ErrorBoundary';

const hash = window.location.hash;
let view;
if (hash.includes('widget')) view = <Widget />;
else if (hash.includes('screenshot')) view = <ScreenshotOverlay />;
else if (hash.includes('reminder')) view = <ReminderPopup />;
else view = <Panel />;

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ErrorBoundary>{view}</ErrorBoundary></React.StrictMode>
);
