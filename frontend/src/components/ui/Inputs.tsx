/**
 * Input building blocks: the search box and the modal that wraps a vertical form.
 */
import { Form, Input, Modal, type FormInstance, type ModalProps } from 'antd'
import type { SearchProps } from 'antd/es/input'

/** Search box with a clear button. */
export function SearchInput(props: SearchProps) {
  return <Input.Search allowClear {...props} />
}

interface FormModalProps extends ModalProps {
  /** Form instance from Form.useForm(). */
  form: FormInstance
  /** Initial form values. */
  initialValues?: object
}

/** Modal holding a vertical form; the form is destroyed when the modal closes. */
export function FormModal({ form, initialValues, children, ...props }: FormModalProps) {
  return (
    <Modal destroyOnHidden {...props}>
      <Form form={form} layout="vertical" initialValues={initialValues}>{children}</Form>
    </Modal>
  )
}
