/** Besked när arbete med många kunder på en gång stoppades. Null när felet är ett annat. */
export function bulkWorkError(error: { code?: string | null; message: string }): string | null {
  if (error.code === "55P03" || error.message.includes("customer_batch_busy")) {
    return "En annan import eller utdelning pågår i företaget. Vänta en minut och försök igen. Inget har sparats.";
  }
  if (error.code === "57014") return "Det blev för många kunder på en gång. Dela upp dem i mindre delar. Inget har sparats.";
  return null;
}
