export type DialogButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

export type DialogRequest = {
  title: string;
  message: string;
  buttons: DialogButton[];
};

type DialogPresenter = (request: DialogRequest) => void;
let presenter: DialogPresenter | null = null;

export function registerDialogPresenter(next: DialogPresenter) {
  presenter = next;
  return () => {
    if (presenter === next) presenter = null;
  };
}

/** App-wide styled dialog API, compatible with the common Alert.alert call shape. */
export function presentDialog(title: string, message: string, buttons?: DialogButton[]) {
  presenter?.({ title, message, buttons: buttons?.length ? buttons : [{ text: 'Зрозуміло' }] });
}
