import { ImageResponse } from "next/og";

export const alt = "ChooLink — Good food, good people.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        overflow: "hidden",
        background: "#102D59",
        color: "#FFFFFF",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div
        style={{
          position: "absolute",
          right: -155,
          top: -260,
          width: 700,
          height: 700,
          borderRadius: 350,
          background: "linear-gradient(145deg, #1B477D 5%, #102D59 72%)",
          border: "1px solid rgba(255,255,255,0.08)",
        }}
      />
      <div
        style={{
          position: "absolute",
          right: 80,
          bottom: -310,
          width: 500,
          height: 500,
          borderRadius: 250,
          border: "1px solid rgba(221,175,54,0.24)",
        }}
      />
      <div
        style={{
          position: "absolute",
          right: 125,
          top: 65,
          width: 465,
          height: 465,
          borderRadius: 232,
          background: "linear-gradient(145deg, #F6F0DF, #D8C9A6)",
          boxShadow: "0 30px 90px rgba(0,0,0,0.3)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            width: 398,
            height: 398,
            borderRadius: 199,
            background: "#FFFFFF",
            border: "12px solid #E8E0CC",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "inset 0 0 0 2px rgba(16,45,89,0.08)",
          }}
        >
          <div
            style={{
              width: 320,
              height: 320,
              borderRadius: 160,
              position: "relative",
              overflow: "hidden",
              display: "flex",
              background:
                "radial-gradient(circle at 34% 30%, #F8B84D 0, #E77A23 58%, #BE471B 100%)",
              boxShadow: "inset 0 0 0 12px rgba(124,42,18,0.18)",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 44,
                top: 46,
                width: 232,
                height: 225,
                borderRadius: "48% 52% 45% 55%",
                background:
                  "radial-gradient(ellipse at 42% 34%, #F9C763 0, #F2A33A 38%, #D96B20 78%, #B94B1C 100%)",
                transform: "rotate(-12deg)",
                boxShadow: "inset 0 0 15px rgba(116,45,16,0.25)",
              }}
            />
            {[
              [92, 82, "#7D9B3D"],
              [190, 100, "#E8D276"],
              [145, 164, "#7D9B3D"],
              [220, 184, "#F3D889"],
              [80, 196, "#C94C32"],
              [179, 226, "#F3D889"],
              [120, 122, "#F1D27C"],
              [224, 69, "#C94C32"],
            ].map(([left, top, color], index) => (
              <div
                key={index}
                style={{
                  position: "absolute",
                  left: Number(left),
                  top: Number(top),
                  width: index % 3 === 0 ? 20 : 15,
                  height: index % 3 === 0 ? 14 : 11,
                  borderRadius: "50%",
                  background: String(color),
                  transform: `rotate(${index * 23}deg)`,
                  boxShadow: "0 2px 3px rgba(75,35,12,0.18)",
                }}
              />
            ))}
            <div
              style={{
                position: "absolute",
                left: 171,
                top: 124,
                width: 22,
                height: 22,
                borderRadius: 11,
                background: "#F7E5A1",
                boxShadow: "0 0 0 3px rgba(255,255,255,0.2)",
              }}
            />
          </div>
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: 84,
          top: 74,
          display: "flex",
          alignItems: "center",
          gap: 14,
        }}
      >
        <div
          style={{
            width: 54,
            height: 54,
            borderRadius: 17,
            background: "#DDAF36",
            color: "#102D59",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 33,
            fontWeight: 800,
          }}
        >
          C
        </div>
        <div style={{ fontSize: 31, fontWeight: 800, letterSpacing: -1 }}>ChooLink</div>
      </div>
      <div
        style={{
          position: "absolute",
          left: 88,
          top: 210,
          width: 540,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            color: "#E8BD53",
            fontSize: 19,
            fontWeight: 700,
            letterSpacing: 4,
            textTransform: "uppercase",
          }}
        >
          YOUR NEIGHBOURHOOD, SERVED
        </div>
        <div
          style={{
            marginTop: 21,
            fontSize: 68,
            lineHeight: 1.06,
            letterSpacing: -2.5,
            fontWeight: 800,
          }}
        >
          Good food.
        </div>
        <div
          style={{
            fontSize: 68,
            lineHeight: 1.06,
            letterSpacing: -2.5,
            fontWeight: 800,
            color: "#E8BD53",
          }}
        >
          Good people.
        </div>
        <div
          style={{
            marginTop: 24,
            maxWidth: 475,
            fontSize: 24,
            lineHeight: 1.45,
            color: "#DCE6F2",
          }}
        >
          Discover local kitchens. Order a favourite. Treat someone with Pay for Me.
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: 90,
          bottom: 56,
          display: "flex",
          alignItems: "center",
          gap: 12,
          color: "#DCE6F2",
          fontSize: 18,
          fontWeight: 600,
        }}
      >
        <div style={{ width: 34, height: 3, borderRadius: 2, background: "#DDAF36" }} />
        Made for sharing
      </div>
    </div>,
    { ...size },
  );
}
