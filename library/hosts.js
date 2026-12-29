// Public build settings only. A request never gets to choose a trusted origin.
export const libraryHost = typeof __OPENVR_HOST__ === 'undefined' ? 'openvr.dev' : __OPENVR_HOST__
export const playHost = 'play.' + libraryHost
