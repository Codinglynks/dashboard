/* global Response, URL, fetch, console */
const WORKERS = ['panel-web', 'panel-api'];

function badge(label, message, color) {
  return Response.json(
    { schemaVersion: 1, label, message, color },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  );
}

const formatDate = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

export default {
  async fetch(request, env) {
    // Liste fermée : le token ne doit pas permettre d'interroger d'autres Workers.
    const name = new URL(request.url).pathname.slice(1);
    if (!WORKERS.includes(name)) return new Response('Not found', { status: 404 });

    // Les erreurs sont renvoyées en 200 pour que shields.io affiche le badge rouge.
    try {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/workers/scripts/${name}/deployments`,
        { headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` } },
      );
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(`API Cloudflare : ${response.status}`);

      // Le premier déploiement de la liste est celui qui sert le trafic.
      const createdOn = new Date(data.result.deployments[0].created_on);
      return badge(name, formatDate.format(createdOn), 'brightgreen');
    } catch (error) {
      console.error(name, error.message);
      return badge(name, 'erreur', 'red');
    }
  },
};
