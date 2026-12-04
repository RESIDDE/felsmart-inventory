// A letterhead mark for businesses without an uploaded logo: the Felsmart bars in the business's colour and its name.
import { BrandMark } from "../../shared/components/ui.jsx";

export default function Wordmark({ name, color, size = 34 }) {
  return (
    <span className="wordmark" style={{ "--wm": color }}>
      <BrandMark size={size} color={color} />
      <span className="wordmark-name">{name}</span>
    </span>
  );
}
