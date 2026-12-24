import { requireNativeModule } from 'expo';

/** Hands a copy to the system: a save window on Mac and Android, the share sheet on iPhone. */
export async function exportPhoto(jpeg: string, name: string): Promise<void> {
  await requireNativeModule<{ exportPhoto(jpeg: string, name: string): Promise<void> }>('PhotoNotes')
    .exportPhoto(jpeg, name);
}
