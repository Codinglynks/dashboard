import type { ComponentType } from 'react';
import VError404 from '../../vendor/edp/components/Errors/Error404';

const Error404 = VError404 as ComponentType;

/** Page 404 d'EDP (logo et illustration du panel). */
export function NotFoundPage() {
  return <Error404 />;
}
