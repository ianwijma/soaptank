'use client';
import { useEffect } from 'react';
import { registerServiceWorker } from '@/game/services/service-worker';

/** Shows nothing. */
export default function OfflineSupport() {
  useEffect(registerServiceWorker, []);
  return null;
}
