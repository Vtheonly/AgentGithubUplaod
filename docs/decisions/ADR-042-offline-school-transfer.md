# ADR-042 · Manual school database exchange

Implemented for Windows evaluation on 27 December 2026. The school requires a workstation to keep working without a permanent server or internet. The owner requested export to another PC during a Supabase outage.

Each Windows profile holds a versioned IndexedDB document. A strict revision check and encrypted file commit protect the previous save against stale writers. The installed and portable programs use the same profile. Local aliases keep different captures separate. The embedded runtime needs no database server to open a prepared file. PGlite prepares a new Excel-based copy locally. A connected super administrator can instead request a consistent projection of a completed import under the caller’s permissions.

The file contains a dated school snapshot, a local event journal and quarantined queue records. Profile keys are non-exportable Web Crypto P-256 keys. Verify both public codes independently. ECDH and HKDF bind the AES-GCM transfer to the sender and recipient. A receiving PC sets its own password. A lost profile can mean a lost key. Keep a verified second copy with an authorized person.

Only copies with the same initial snapshot and origin can merge. A repeated event ID with different content fails. Keep competing payments, freeze that family and review the evidence. Equal amounts and shared phones cannot establish duplication. A transferred queue record cannot execute. Changing the starting snapshot requires a new alias.

The operator has access to the entire supported copy. Local names are declarative. Staff roles, revocation and the approved offline access period remain open. Keep provisional notes and registration drafts separate from posted obligations. ADR-004 retains official receipt numbering on the server. See the [Windows guide](../recovery/windows-hors-ligne.md).
