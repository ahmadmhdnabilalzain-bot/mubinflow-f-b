-- One online page of a company belongs to one payment: what the company says about its reference cannot land on two.
create unique index attempt_one_company_ref on payments.attempt (company_id, branch_id, provider, provider_ref)
  where kind = 'charge' and method = 'online' and provider_ref is not null;
