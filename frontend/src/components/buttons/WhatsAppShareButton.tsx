import Button, { type ButtonProps } from "@mui/material/Button";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";

type WhatsAppShareButtonProps = Omit<ButtonProps, "children"> & {
  label?: string;
};

// WhatsApp green, dark enough for white text to stay readable (5.4:1).
const WHATSAPP_GREEN = "#157A44";
const WHATSAPP_GREEN_HOVER = "#11663A";

export function WhatsAppShareButton({
  label = "Share on WhatsApp",
  sx,
  ...props
}: WhatsAppShareButtonProps) {
  return (
    <Button
      variant="contained"
      disableElevation
      startIcon={<WhatsAppIcon />}
      sx={[
        {
          textTransform: "none",
          fontWeight: 700,
          bgcolor: WHATSAPP_GREEN,
          color: "#fff",
          "&:hover": { bgcolor: WHATSAPP_GREEN_HOVER },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...props}
    >
      {label}
    </Button>
  );
}
