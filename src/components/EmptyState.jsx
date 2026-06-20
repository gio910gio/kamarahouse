const EmptyState = ({ title = 'ჩანაწერები არ არის', description = 'მონაცემები ჯერ არ დამატებულა.' }) => (
  <div className="empty-state">
    <h3>{title}</h3>
    <p>{description}</p>
  </div>
);

export default EmptyState;
