// The native class owns script objects. MenuService keeps weak identities,
// display order, and the host's modal popup and event registrations.
export const menuClass = String.raw`
var MenuItem = __host("Menu.class");
`
