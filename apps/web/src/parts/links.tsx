/** Las direcciones que alguien pega dentro de un texto, ya como enlaces. */
import { Link } from "@/lib/router";

/** Direcciones de internet, sin el punto o la coma con que termina la frase. */
const ADDRESS = /(https?:\/\/\S*[^\s.,:!?)\]"'])/;

/** Quien escribe el anuncio pega sus enlaces como texto: así se pueden tocar. */
export const withLinks = (text: string) =>
  text.split(ADDRESS).map((piece, index) =>
    index % 2 === 1 ? (
      <Link key={index} href={piece} target="_blank">
        {piece}
      </Link>
    ) : (
      piece
    )
  );
