// Barbosa e Biondi Advogados: service worker mínimo (permite instalar no celular).
// Não guarda nada em cache: sempre busca a versão mais recente do sistema.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
