import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PhotoForm from '../../components/PhotoForm';
import { ThemeProvider } from '../../ThemeContext';
import { trackEvent } from '../../analytics';
import { compressImage } from '../../photoImage';

vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
// jsdom has no canvas: the picked file comes back as this image.
const DATA_URL = 'data:image/jpeg;base64,AAAA';
vi.mock('../../photoImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../photoImage')>()),
  compressImage: vi.fn(async () => ({ dataUrl: DATA_URL, width: 640, height: 480 })),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PhotoForm: correcting a photo', () => {
  const OLD = 'data:image/jpeg;base64,OLD';

  function renderEditing(dataUrl = OLD) {
    const onAdd = vi.fn();
    const { container } = render(
      <ThemeProvider>
        <PhotoForm categories={[]} editing={{ dataUrl, comment: '前' }} onAdd={onAdd} onCancel={vi.fn()} />
      </ThemeProvider>,
    );
    const gallery = container.querySelector<HTMLInputElement>('input[type="file"]:not([capture])');
    if (!gallery) throw new Error('file input not found');
    return { onAdd, gallery, user: userEvent.setup() };
  }
  const saveButton = () => screen.getByRole('button', { name: '保存する' });

  it('starts from the photo and comment, and can be saved with only the comment changed', async () => {
    const { onAdd, user } = renderEditing();
    expect(screen.getByRole('heading', { name: '写真を直す' })).toBeInTheDocument();
    expect(screen.getByAltText('今の写真')).toHaveAttribute('src', OLD);
    await user.clear(screen.getByLabelText('コメント'));
    await user.click(saveButton());
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ dataUrl: OLD, comment: '' }));
  });

  it('replaces the photo without recording any photo_add event, also when cancelled or rejected', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const { onAdd, gallery, user } = renderEditing();
    await user.click(screen.getByRole('button', { name: 'ギャラリーから選択' }));
    fireEvent(gallery, new Event('cancel'));
    await user.click(screen.getByRole('button', { name: 'ギャラリーから選択' }));
    const tooLarge = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    Object.defineProperty(tooLarge, 'size', { value: 10 * 1024 * 1024 + 1 });
    await user.upload(gallery, tooLarge);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText('今の写真')).toHaveAttribute('src', OLD);

    await user.click(screen.getByRole('button', { name: 'ギャラリーから選択' }));
    await user.upload(gallery, new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(screen.getByAltText('今の写真')).toHaveAttribute('src', DATA_URL));
    await user.click(saveButton());
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ dataUrl: DATA_URL, comment: '前', width: 640, height: 480 }));
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('cannot be saved while the picked photo is being read, and can again when reading fails', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    const { onAdd, gallery, user } = renderEditing();
    let fail: (error: Error) => void = () => {};
    vi.mocked(compressImage).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    await user.upload(gallery, new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    expect(saveButton()).toBeDisabled();
    fireEvent.submit(saveButton());
    expect(onAdd).not.toHaveBeenCalled();

    fail(new Error('broken'));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.getByAltText('今の写真')).toHaveAttribute('src', OLD);
  });

  it('says so for a photo that could not be read, and can still be saved', async () => {
    const { onAdd, user } = renderEditing('');
    expect(screen.getByText('写真を読めませんでした')).toBeInTheDocument();
    await user.type(screen.getByLabelText('コメント'), '後');
    await user.click(saveButton());
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ dataUrl: '', comment: '前後' }));
  });
});
