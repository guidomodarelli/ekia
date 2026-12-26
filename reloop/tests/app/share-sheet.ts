/** El borde del sistema que permite entregar archivos desde un gesto de la persona. */
export function installShareSheet(accepts: (files: File[]) => boolean = () => true): { shared: File[][] } {
  const shared: File[][] = [];
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    value: (data: { files?: File[] }) => accepts(data.files ?? []),
  });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (data: { files?: File[] }) => void shared.push(data.files ?? []),
  });
  return { shared };
}
export const removeShareSheet = () => {
  Reflect.deleteProperty(navigator, "canShare");
  Reflect.deleteProperty(navigator, "share");
};
