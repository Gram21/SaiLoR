import { linkifyText } from '../model/linkify'

/** Renders plain text with detected URLs turned into external links. */
export function LinkifiedText({ text }: { text: string }) {
  return (
    <>
      {linkifyText(text).map((seg, i) =>
        seg.href ? (
          <a key={i} href={seg.href} target="_blank" rel="noreferrer">
            {seg.text}
          </a>
        ) : (
          seg.text
        ),
      )}
    </>
  )
}
