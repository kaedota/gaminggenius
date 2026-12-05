import{guestWalletURL}from'./wallet-route.mjs?v=20261205-unified-v4';
const destination=guestWalletURL(location.href);
if(destination)location.replace(destination);
else await import('./wallet-account.mjs?v=20261205-unified-v4');
