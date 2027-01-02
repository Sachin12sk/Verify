/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-e199cb62'], (function (workbox) { 'use strict';

  self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    }
  });

  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "offline.html",
    "revision": "10e55d0a63b27c0dc56cc029f88f0e53"
  }, {
    "url": "index.html",
    "revision": "035b05f2473d81e9a59d11db35490304"
  }, {
    "url": "icon.svg",
    "revision": "148519f661ffec47ac446660d83e6aec"
  }, {
    "url": "404.html",
    "revision": "035b05f2473d81e9a59d11db35490304"
  }, {
    "url": "assets/vendor-react-207E9svJ.js",
    "revision": null
  }, {
    "url": "assets/vendor-icons-B3Mnu2dI.js",
    "revision": null
  }, {
    "url": "assets/vendor-firebase-Cx01g_VE.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-BLXQ4ufn.js",
    "revision": null
  }, {
    "url": "assets/realtimeClient-D5u9Sh0P.js",
    "revision": null
  }, {
    "url": "assets/index-CnKk7LI9.js",
    "revision": null
  }, {
    "url": "assets/index-8oIvOjQe.css",
    "revision": null
  }, {
    "url": "assets/geolocationService-BOyuNHm9.js",
    "revision": null
  }, {
    "url": "assets/StoreSettingsModal-CqlBX-L7.js",
    "revision": null
  }, {
    "url": "assets/StoreContext-D2tuIRYf.js",
    "revision": null
  }, {
    "url": "assets/SearchResultsView-BErR2o9s.js",
    "revision": null
  }, {
    "url": "assets/ProductDetailSheet-DnvryQ36.js",
    "revision": null
  }, {
    "url": "assets/OrdersDrawer-DjTdP6cq.js",
    "revision": null
  }, {
    "url": "assets/LocationModal-CGG4TABF.js",
    "revision": null
  }, {
    "url": "assets/DeliveryPartnerPanel-Di1rSPVe.js",
    "revision": null
  }, {
    "url": "assets/CustomerAccountModal-Bkw28odA.js",
    "revision": null
  }, {
    "url": "assets/CategoryListingPage-Bdx-WAFe.js",
    "revision": null
  }, {
    "url": "assets/CartDrawer-D1nKUOf1.js",
    "revision": null
  }, {
    "url": "assets/AdminReportsSection-JN5kGfLM.js",
    "revision": null
  }, {
    "url": "assets/AdminLiveTrackingSection-Dxkqyxiu.js",
    "revision": null
  }, {
    "url": "assets/AdminDeliveryPartnersSection-D1Ye6yyN.js",
    "revision": null
  }, {
    "url": "assets/AdminDashboard-D3J9M9a0.js",
    "revision": null
  }, {
    "url": "assets/AdminBulkPriceManager-RS1d0G-a.js",
    "revision": null
  }, {
    "url": "assets/AdminAppUpdateSection-Dfe8ufA7.js",
    "revision": null
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "ab35b1fb7a27e3fdf0f9dafebe275a9a"
  }, {
    "url": "pwa-512x512.png",
    "revision": "095d4de8b84cfa64674c43037b66e126"
  }, {
    "url": "pwa-192x192.png",
    "revision": "96211d15a87dc35f9780b5e31366a6d9"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "83cc30afcb5b13e6bc03e7d1e9719bd7"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "83cc30afcb5b13e6bc03e7d1e9719bd7"
  }, {
    "url": "icon.svg",
    "revision": "148519f661ffec47ac446660d83e6aec"
  }, {
    "url": "offline.html",
    "revision": "10e55d0a63b27c0dc56cc029f88f0e53"
  }, {
    "url": "pwa-192x192.png",
    "revision": "96211d15a87dc35f9780b5e31366a6d9"
  }, {
    "url": "pwa-512x512.png",
    "revision": "095d4de8b84cfa64674c43037b66e126"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "ab35b1fb7a27e3fdf0f9dafebe275a9a"
  }, {
    "url": "manifest.webmanifest",
    "revision": "3baf31d5d7df0a248ca97afa18a6b95f"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//, /^\/sw\.js$/, /^\/offline\.html$/, /^\/404\.html$/]
  }));
  workbox.registerRoute(/\/api\/(?:admin|delivery|orders|auth|customer|firebase)(?:\/|$|\?)/i, new workbox.NetworkOnly(), 'GET');
  workbox.registerRoute(/\/api\/store\/public/i, new workbox.NetworkFirst({
    "cacheName": "vegify-store-public-cache",
    "networkTimeoutSeconds": 4,
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 5,
      maxAgeSeconds: 21600
    }), new workbox.CacheableResponsePlugin({
      statuses: [200]
    })]
  }), 'GET');
  workbox.registerRoute(/\/src\/assets\/images\/.*\.(?:jpg|jpeg|png|webp)$/i, new workbox.CacheFirst({
    "cacheName": "vegify-catalog-images-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 80,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/\/api\/uploads\/.*/i, new workbox.CacheFirst({
    "cacheName": "vegify-uploads-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 120,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
