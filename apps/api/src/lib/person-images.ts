/** Foto y firma de una persona. Al cambiarla, la anterior se borra del servidor. */
import { lockPeople } from "./access-links.js";
import { transaction } from "./notify.js";
import { removeUnusedAssets } from "./uploads.js";

export async function replaceImage(userId: string, kind: "photo" | "signature", assetId: string | null): Promise<void> {
  const previous = await transaction(async (tx) => {
    // De una en una: con dos fotos al mismo tiempo, la que no quedó también se borra.
    await lockPeople(tx, [userId]);
    const person = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { photoAssetId: true, signatureAssetId: true }
    });
    await tx.user.update({
      where: { id: userId },
      data: kind === "photo" ? { photoAssetId: assetId } : { signatureAssetId: assetId }
    });
    return kind === "photo" ? person.photoAssetId : person.signatureAssetId;
  });
  await removeUnusedAssets([previous]);
}
