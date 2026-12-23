import type { AiError } from '../integrations/ai';
import { badRequest, HttpError } from '../lib/http';

/** Refus ou panne du fournisseur d'IA, tel qu'affiché. */
export function aiHttpError(err: AiError): HttpError {
  switch (err.code) {
    case 'invalid_key':
      return badRequest('Cette clé API est refusée par le fournisseur.', 'ai_invalid_key');
    case 'quota':
      return new HttpError(502, 'ai_quota', 'Quota ou crédit épuisé chez le fournisseur.');
    case 'bad_output':
      return new HttpError(502, 'ai_bad_output', 'L’IA n’a pas donné de réponse utilisable.');
    default:
      return new HttpError(
        502,
        'ai_unavailable',
        'Le fournisseur ne répond pas. Réessayez plus tard.',
      );
  }
}
