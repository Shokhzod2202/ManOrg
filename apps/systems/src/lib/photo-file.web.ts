/** Only for looking at the screens in a computer's browser while building. */
export const keepPhoto = async (uri: string): Promise<string> => uri;
export const photoPart = async (uri: string): Promise<Blob> => (await fetch(uri)).blob();
export const dropPhoto = async (): Promise<void> => undefined;
export const dropPhotos = async (): Promise<void> => undefined;
