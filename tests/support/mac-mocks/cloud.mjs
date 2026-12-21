// Faux module src/utils/cloud : la base partagée en mémoire.
export const cloud = { status: 'ready', pools: {}, quotes: {}, mac: {}, mac_clients: {}, mac_docs: {}, mac_services: {} };
export const writes = [];
export const getCloud = () => cloud;
export const isCloudReady = () => cloud.status === 'ready';
export const putCloudDoc = async (col, id, data) => { writes.push({ col, id, data }); cloud[col][id] = { id, ...data }; };
export const mergeCloudDoc = async (col, id, data) => { writes.push({ col, id, data, merge: true }); cloud[col][id] = { ...(cloud[col][id] || { id }), ...data }; };
export const putMac = async (name, data) => { cloud.mac[name] = data; };
export const markQuoteImported = async (id, macId) => { cloud.quotes[id] = { ...cloud.quotes[id], macId }; };
export const markQuoteAcceptedOnMac = async id => { cloud.quotes[id] = { ...cloud.quotes[id], macAccepted: true }; };
export const resetCloud = () => { for (const c of ['pools', 'quotes', 'mac', 'mac_clients', 'mac_docs', 'mac_services']) cloud[c] = {}; writes.length = 0; };
