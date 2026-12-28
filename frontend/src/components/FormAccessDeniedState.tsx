import { FC } from 'react'
import { Link } from 'react-router'

interface FormAccessDeniedStateProps {
  title: string
  description: string
  backLabel: string
  backHref: string
}

const FormAccessDeniedState: FC<FormAccessDeniedStateProps> = ({
  title,
  description,
  backLabel,
  backHref,
}) => {
  return (
    <div className="container py-5">
      <div className="row justify-content-center">
        <div className="col-xl-7 col-lg-8">
          <div className="card border-0 shadow-sm overflow-hidden">
            <div className="card-body p-4 p-md-5">
              <h1 className="h3 mb-3">{title}</h1>
              <p className="text-muted mb-4">{description}</p>
              <div className="d-flex flex-wrap gap-2">
                <Link to={backHref} className="btn btn-primary">
                  {backLabel}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default FormAccessDeniedState
