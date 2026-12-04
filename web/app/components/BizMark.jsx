// A business's own mark: its logo icon when it has one (FEL Agro, FEL Properties), otherwise the Felsmart bars in its
// colour. Used in the side bar, the header and the business switcher.
import { BrandMark } from "../../shared/components/ui.jsx";

export default function BizMark({ biz, size = 28 }) {
  if (biz.mark) {
    return (
      <span className={`biz-mark${biz.mark.plate ? " plate" : ""}`} style={{ "--s": `${size}px` }} aria-hidden="true">
        <img src={biz.mark.src} alt="" draggable="false" />
      </span>
    );
  }
  return <BrandMark size={size * 0.82} color={biz.key === "felsmart" ? "#FF3A20" : biz.color} />;
}
