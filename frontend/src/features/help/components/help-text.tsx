/** Texto de una guía: lo que va entre ** se pinta en negrita. */
export function HelpText({ text }: { text: string }) {
  return text.split('**').map((part, index) =>
    index % 2 === 1 ? (
      <strong key={index} className="font-semibold text-text-strong">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}
