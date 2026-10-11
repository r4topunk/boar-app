// expo-modules-core for the identity check: native modules (bundled-assets, download-wake-lock, ...) load but are inert.
const inert = (name) =>
  new Proxy({}, { get: (_, k) => (k === "then" ? undefined : async () => { throw new Error(`native module ${name}.${String(k)} is not available in the identity check`); }) });
export const requireNativeModule = inert;
export const requireOptionalNativeModule = () => null;
export class EventEmitter { addListener() { return { remove() {} }; } removeAllListeners() {} emit() {} }
export class NativeModule extends EventEmitter {}
export class SharedObject extends EventEmitter {}
export const Platform = { OS: "android" };
export default { requireNativeModule, requireOptionalNativeModule, EventEmitter, NativeModule, SharedObject, Platform };
