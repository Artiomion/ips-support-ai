import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AttachmentPicker } from "./Attachments";

afterEach(cleanup);

it("shows validation and server-side upload errors", async () => {
  const upload = vi.fn().mockRejectedValue(new Error("Invalid image"));
  render(<AttachmentPicker attachments={[]} busy={false} onRemove={vi.fn()} upload={upload} />);
  const input = screen.getByLabelText("Прикрепить изображение");
  fireEvent.change(input, { target: { files: [new File(["x"], "notes.txt", { type: "text/plain" })] } });
  expect(screen.getByRole("alert").textContent).toContain("JPEG, PNG или WebP");
  expect(upload).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { files: [new File(["x"], "photo.png", { type: "image/png" })] } });
  expect((await screen.findByRole("alert")).textContent).toContain("Не удалось загрузить изображение");
  expect(upload).toHaveBeenCalledTimes(1);
});
